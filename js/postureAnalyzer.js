import { CONFIG, SENSITIVITY_PRESETS } from "./config.js";

const RAD_TO_DEG = 180 / Math.PI;

/**
 * Computes the trimmed mean (middle 60%) of a numeric array to reject outlier frames.
 */
function trimmedMean(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const trim = Math.floor(sorted.length * 0.2);
  const slice = sorted.slice(trim, sorted.length - trim || sorted.length);
  return slice.reduce((sum, v) => sum + v, 0) / slice.length;
}

/**
 * Extracts and validates only the left and right shoulder landmarks.
 * Head landmarks are intentionally excluded so natural head movement never triggers alerts.
 */
export function extractShoulders(landmarks, worldLandmarks = null) {
  if (!landmarks || landmarks.length <= CONFIG.LANDMARK_RIGHT_SHOULDER) {
    return null;
  }

  const left = landmarks[CONFIG.LANDMARK_LEFT_SHOULDER];
  const right = landmarks[CONFIG.LANDMARK_RIGHT_SHOULDER];
  if (!left || !right) {
    return null;
  }

  const minVis = CONFIG.MIN_SHOULDER_VISIBILITY;
  const leftVis = left.visibility ?? 1;
  const rightVis = right.visibility ?? 1;
  if (leftVis < minVis || rightVis < minVis) {
    return null;
  }

  const m = CONFIG.FRAME_EDGE_MARGIN;
  const inFrame = (pt) => pt.x > m && pt.x < 1 - m && pt.y > m && pt.y < 1 - m;
  if (!inFrame(left) || !inFrame(right)) {
    return null;
  }

  let world = null;
  if (worldLandmarks && worldLandmarks.length > CONFIG.LANDMARK_RIGHT_SHOULDER) {
    const wl = worldLandmarks[CONFIG.LANDMARK_LEFT_SHOULDER];
    const wr = worldLandmarks[CONFIG.LANDMARK_RIGHT_SHOULDER];
    if (wl && wr) {
      world = { left: wl, right: wr };
    }
  }

  return { left, right, world };
}

/**
 * Computes raw geometric shoulder metrics for a single frame.
 */
export function computeShoulderMetrics(shoulders) {
  const { left, right, world } = shoulders;
  const dx = left.x - right.x;
  const dy = left.y - right.y;
  const width2D = Math.hypot(dx, dy);
  const midX = (left.x + right.x) / 2;
  const midY = (left.y + right.y) / 2;

  // Angle of the shoulder line relative to horizontal (distance-invariant)
  const tiltDeg = Math.atan2(dy, Math.abs(dx) || 1e-6) * RAD_TO_DEG;

  // 3D metric shoulder metrics from hip-centered world landmarks (distance-invariant)
  let forwardLeanDeg = null;
  let worldWidthX = null;
  let twistDeg = null;
  if (world) {
    const wy = (world.left.y + world.right.y) / 2;
    const wz = (world.left.z + world.right.z) / 2;
    // In MediaPipe world space, -y is upward and -z is toward the camera
    forwardLeanDeg = Math.atan2(-wz, -wy || 1e-6) * RAD_TO_DEG;
    // Horizontal 3D span in meters; shrinks when shoulders roll/curl inward
    worldWidthX = Math.abs(world.left.x - world.right.x);
    // 3D depth twist angle when one shoulder hunches forward ahead of the other
    twistDeg = Math.atan2(Math.abs(world.left.z - world.right.z), worldWidthX || 1e-6) * RAD_TO_DEG;
  }

  return { width2D, midX, midY, tiltDeg, forwardLeanDeg, worldWidthX, twistDeg };
}

/**
 * Stateful, distance-invariant shoulder posture & presence analyzer.
 * Uses trimmed-median calibration, adaptive low-pass smoothing, and Schmitt-trigger hysteresis.
 */
export class PostureAnalyzer {
  constructor(config = CONFIG) {
    this.config = { ...config };
    this.resetAll();
  }

  setSensitivity(level) {
    const preset = SENSITIVITY_PRESETS[level];
    if (preset) {
      Object.assign(this.config, preset);
    }
  }

  resetAll() {
    this.baseline = null;
    this.warmupCount = 0;
    this.calibrationSamples = [];
    this.calibrationStartedAt = null;
    this.smoothed = null;
    this.absentSince = null;
    this.badPostureSince = null;
    this.activeReasons = new Set();
  }

  startCalibration(now = Date.now()) {
    this.resetAll();
    this.calibrationStartedAt = now;
  }

  /**
   * Collects calibration frames while the user sits upright.
   * Skips initial warmup frames so the user settles after clicking, then computes a trimmed median baseline.
   */
  addCalibrationSample(landmarks, worldLandmarks = null, now = Date.now()) {
    if (this.calibrationStartedAt === null) {
      this.calibrationStartedAt = now;
    }

    const shoulders = extractShoulders(landmarks, worldLandmarks);
    if (!shoulders) {
      const timedOut = now - this.calibrationStartedAt > this.config.CALIBRATION_TIMEOUT_MS;
      return {
        done: false,
        progress: this.calibrationSamples.length / this.config.CALIBRATION_SAMPLES,
        timedOut,
        visible: false,
        baseline: null,
      };
    }

    const metrics = computeShoulderMetrics(shoulders);
    if (metrics.width2D < 0.05) {
      return {
        done: false,
        progress: this.calibrationSamples.length / this.config.CALIBRATION_SAMPLES,
        timedOut: false,
        visible: false,
        baseline: null,
      };
    }

    const warmupNeeded = this.config.CALIBRATION_WARMUP_FRAMES ?? 0;
    if (this.warmupCount < warmupNeeded) {
      this.warmupCount += 1;
      return { done: false, progress: 0, timedOut: false, visible: true, baseline: null };
    }

    this.calibrationSamples.push(metrics);
    const progress = Math.min(1, this.calibrationSamples.length / this.config.CALIBRATION_SAMPLES);

    if (this.calibrationSamples.length >= this.config.CALIBRATION_SAMPLES) {
      const robust = (key) => {
        const vals = this.calibrationSamples.map((s) => s[key]).filter((v) => v !== null && v !== undefined);
        return trimmedMean(vals);
      };

      this.baseline = {
        width2D: robust("width2D"),
        midY: robust("midY"),
        tiltDeg: robust("tiltDeg"),
        forwardLeanDeg: robust("forwardLeanDeg"),
        worldWidthX: robust("worldWidthX"),
        twistDeg: robust("twistDeg"),
      };
      this.smoothed = { ...this.baseline };
      this.absentSince = null;
      this.badPostureSince = null;
      this.activeReasons.clear();

      return { done: true, progress: 1, timedOut: false, visible: true, baseline: this.baseline };
    }

    return { done: false, progress, timedOut: false, visible: true, baseline: null };
  }

  /**
   * Evaluates a monitoring frame against the saved personal baseline.
   * All 5 checks are distance-invariant and ignore head landmarks completely.
   */
  analyzeFrame(landmarks, worldLandmarks = null, now = Date.now()) {
    if (!this.baseline) {
      return { status: "uncalibrated", visible: false, alertActive: false, reasons: [], metrics: null };
    }

    const shoulders = extractShoulders(landmarks, worldLandmarks);
    if (!shoulders) {
      if (this.absentSince === null) {
        this.absentSince = now;
      }
      this.badPostureSince = null;
      this.activeReasons.clear();

      const absentMs = now - this.absentSince;
      const isAbsent = absentMs >= this.config.ABSENCE_THRESHOLD_MS;

      return {
        status: isAbsent ? "absent" : "temporarily_missing",
        visible: false,
        alertActive: false,
        absentMs,
        badPostureMs: 0,
        reasons: [],
        metrics: null,
      };
    }

    this.absentSince = null;
    const raw = computeShoulderMetrics(shoulders);
    const smoothed = this._adaptiveSmooth(raw);

    const scale = smoothed.width2D / this.baseline.width2D;
    const expectedMidY = 0.5 + scale * (this.baseline.midY - 0.5);
    const dropRatio = (smoothed.midY - expectedMidY) / smoothed.width2D;
    const tiltDeltaDeg = Math.abs(smoothed.tiltDeg - this.baseline.tiltDeg);

    let forwardDeltaDeg = 0;
    if (smoothed.forwardLeanDeg !== null && this.baseline.forwardLeanDeg !== null) {
      forwardDeltaDeg = smoothed.forwardLeanDeg - this.baseline.forwardLeanDeg;
    }

    let curlRatio = 0;
    if (smoothed.worldWidthX !== null && this.baseline.worldWidthX !== null && this.baseline.worldWidthX > 0.05) {
      curlRatio = (this.baseline.worldWidthX - smoothed.worldWidthX) / this.baseline.worldWidthX;
    }

    let twistDeltaDeg = 0;
    if (smoothed.twistDeg !== null && this.baseline.twistDeg !== null) {
      twistDeltaDeg = Math.abs(smoothed.twistDeg - this.baseline.twistDeg);
    }

    // Apply Schmitt-trigger hysteresis so borderline posture does not flicker
    const exit = this.config.HYSTERESIS_EXIT_FACTOR ?? 0.78;
    const check = (key, value, threshold) => {
      const limit = this.activeReasons.has(key) ? threshold * exit : threshold;
      if (value > limit) {
        this.activeReasons.add(key);
        return true;
      }
      this.activeReasons.delete(key);
      return false;
    };

    const reasons = [];
    if (check("back_slouch", dropRatio, this.config.SHOULDER_DROP_RATIO_THRESHOLD)) {
      reasons.push("back_slouch");
    } else if (check("shoulder_shrug", -dropRatio, this.config.SHOULDER_SHRUG_RATIO_THRESHOLD)) {
      reasons.push("shoulder_shrug");
    } else {
      this.activeReasons.delete("shoulder_shrug");
    }

    if (check("shoulder_tilt", tiltDeltaDeg, this.config.SHOULDER_TILT_DEG_THRESHOLD)) {
      reasons.push("shoulder_tilt");
    }
    if (check("forward_hunch", forwardDeltaDeg, this.config.TORSO_FORWARD_DEG_THRESHOLD)) {
      reasons.push("forward_hunch");
    }
    if (check("shoulder_curl", curlRatio, this.config.SHOULDER_CURL_RATIO_THRESHOLD)) {
      reasons.push("shoulder_curl");
    }
    if (check("shoulder_twist", twistDeltaDeg, this.config.SHOULDER_TWIST_DEG_THRESHOLD)) {
      reasons.push("shoulder_twist");
    }

    const isBadPosture = reasons.length > 0;
    let alertActive = false;
    let badPostureMs = 0;

    if (isBadPosture) {
      if (this.badPostureSince === null) {
        this.badPostureSince = now;
      } else {
        badPostureMs = now - this.badPostureSince;
        if (badPostureMs >= this.config.BAD_POSTURE_GRACE_MS) {
          alertActive = true;
        }
      }
    } else {
      this.badPostureSince = null;
    }

    return {
      status: alertActive ? "bad_posture" : isBadPosture ? "warning" : "good",
      visible: true,
      isBadPosture,
      alertActive,
      absentMs: 0,
      badPostureMs,
      reasons,
      shoulders,
      metrics: {
        scale,
        expectedMidY,
        dropRatio,
        tiltDeltaDeg,
        forwardDeltaDeg,
        curlRatio,
        twistDeltaDeg,
        width2D: smoothed.width2D,
        midY: smoothed.midY,
      },
    };
  }

  /**
   * Adaptive low-pass filter: smooths aggressively during tiny landmark jitter,
   * and increases responsiveness automatically when genuine posture movement occurs.
   */
  _adaptiveSmooth(raw) {
    if (!this.smoothed) {
      this.smoothed = { ...raw };
      return this.smoothed;
    }

    const minA = this.config.SMOOTHING_MIN_ALPHA ?? 0.18;
    const maxA = this.config.SMOOTHING_MAX_ALPHA ?? 0.58;

    const blend = (prev, curr, scaleRef) => {
      if (prev === null || prev === undefined || curr === null || curr === undefined) {
        return curr;
      }
      const deltaNorm = Math.min(1, Math.abs(curr - prev) / scaleRef);
      const alpha = minA + (maxA - minA) * deltaNorm;
      return prev + alpha * (curr - prev);
    };

    this.smoothed = {
      width2D: blend(this.smoothed.width2D, raw.width2D, 0.04),
      midX: blend(this.smoothed.midX, raw.midX, 0.04),
      midY: blend(this.smoothed.midY, raw.midY, 0.03),
      tiltDeg: blend(this.smoothed.tiltDeg, raw.tiltDeg, 4.0),
      forwardLeanDeg: blend(this.smoothed.forwardLeanDeg, raw.forwardLeanDeg, 5.0),
      worldWidthX: blend(this.smoothed.worldWidthX, raw.worldWidthX, 0.03),
      twistDeg: blend(this.smoothed.twistDeg, raw.twistDeg, 6.0),
    };
    return this.smoothed;
  }
}
