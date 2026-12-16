import { CONFIG, SENSITIVITY_PRESETS } from "./config.js";

const RAD_TO_DEG = 180 / Math.PI;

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
  if (world) {
    const wy = (world.left.y + world.right.y) / 2;
    const wz = (world.left.z + world.right.z) / 2;
    // In MediaPipe world space, -y is upward and -z is toward the camera
    forwardLeanDeg = Math.atan2(-wz, -wy || 1e-6) * RAD_TO_DEG;
    // Horizontal 3D span in meters; shrinks when shoulders roll/curl forward
    worldWidthX = Math.abs(world.left.x - world.right.x);
  }

  return { width2D, midX, midY, tiltDeg, forwardLeanDeg, worldWidthX };
}

/**
 * Stateful, distance-invariant shoulder posture & presence analyzer.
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
    this.calibrationSamples = [];
    this.calibrationStartedAt = null;
    this.smoothed = null;
    this.absentSince = null;
    this.badPostureSince = null;
  }

  startCalibration(now = Date.now()) {
    this.baseline = null;
    this.calibrationSamples = [];
    this.calibrationStartedAt = now;
    this.smoothed = null;
    this.absentSince = null;
    this.badPostureSince = null;
  }

  /**
   * Collects calibration frames while the user sits upright.
   * Returns { done, progress, timedOut, visible, baseline }.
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

    this.calibrationSamples.push(metrics);
    const progress = Math.min(1, this.calibrationSamples.length / this.config.CALIBRATION_SAMPLES);

    if (this.calibrationSamples.length >= this.config.CALIBRATION_SAMPLES) {
      const avg = (fn) =>
        this.calibrationSamples.reduce((sum, s) => sum + fn(s), 0) / this.calibrationSamples.length;

      const avgOptional = (key) => {
        const valid = this.calibrationSamples.filter((s) => s[key] !== null);
        return valid.length > 0 ? valid.reduce((sum, s) => sum + s[key], 0) / valid.length : null;
      };

      this.baseline = {
        width2D: avg((s) => s.width2D),
        midY: avg((s) => s.midY),
        tiltDeg: avg((s) => s.tiltDeg),
        forwardLeanDeg: avgOptional("forwardLeanDeg"),
        worldWidthX: avgOptional("worldWidthX"),
      };
      this.smoothed = { ...this.baseline };
      this.absentSince = null;
      this.badPostureSince = null;

      return { done: true, progress: 1, timedOut: false, visible: true, baseline: this.baseline };
    }

    return { done: false, progress, timedOut: false, visible: true, baseline: null };
  }

  /**
   * Evaluates a monitoring frame against the saved personal baseline.
   *
   * Distance invariance:
   * - Perspective-corrected vertical shift:
   *     expectedMidY = 0.5 + (width2D / baseline.width2D) * (baseline.midY - 0.5)
   *     dropRatio = (midY - expectedMidY) / width2D
   *   Detects both downward back slouching (+dropRatio) and upward shoulder hunching (-dropRatio).
   * - Shoulder tilt angle (tiltDeltaDeg): invariant to distance.
   * - 3D forward upper-back bend (forwardDeltaDeg) & 3D shoulder inward curl (curlRatio):
   *   Computed from metric worldLandmarks, invariant to camera distance.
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
    const smoothed = this._smoothMetrics(raw);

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

    const reasons = [];
    if (dropRatio > this.config.SHOULDER_DROP_RATIO_THRESHOLD) {
      reasons.push("back_slouch");
    } else if (dropRatio < -this.config.SHOULDER_SHRUG_RATIO_THRESHOLD) {
      reasons.push("shoulder_shrug");
    }
    if (tiltDeltaDeg > this.config.SHOULDER_TILT_DEG_THRESHOLD) {
      reasons.push("shoulder_tilt");
    }
    if (forwardDeltaDeg > this.config.TORSO_FORWARD_DEG_THRESHOLD) {
      reasons.push("forward_hunch");
    }
    if (curlRatio > this.config.SHOULDER_CURL_RATIO_THRESHOLD) {
      reasons.push("shoulder_curl");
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
        width2D: smoothed.width2D,
        midY: smoothed.midY,
      },
    };
  }

  _smoothMetrics(raw) {
    if (!this.smoothed) {
      this.smoothed = { ...raw };
      return this.smoothed;
    }
    const a = this.config.SMOOTHING_ALPHA;
    const lerp = (prev, curr) => prev + a * (curr - prev);
    const lerpOpt = (prev, curr) => (prev !== null && curr !== null ? lerp(prev, curr) : curr);

    this.smoothed = {
      width2D: lerp(this.smoothed.width2D, raw.width2D),
      midX: lerp(this.smoothed.midX, raw.midX),
      midY: lerp(this.smoothed.midY, raw.midY),
      tiltDeg: lerp(this.smoothed.tiltDeg, raw.tiltDeg),
      forwardLeanDeg: lerpOpt(this.smoothed.forwardLeanDeg, raw.forwardLeanDeg),
      worldWidthX: lerpOpt(this.smoothed.worldWidthX, raw.worldWidthX),
    };
    return this.smoothed;
  }
}
