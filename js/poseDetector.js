import { CONFIG } from "./config.js";

const VISION_BUNDLE_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";

/**
 * Wraps MediaPipe PoseLandmarker (full model, GPU with automatic CPU fallback)
 * and renders a clean shoulder-only skeletal overlay.
 */
export class PoseDetector {
  constructor() {
    this.landmarker = null;
    this.ready = false;
  }

  async init() {
    if (this.ready) return;

    const { FilesetResolver, PoseLandmarker } = await import(VISION_BUNDLE_URL);
    const vision = await FilesetResolver.forVisionTasks(CONFIG.MEDIAPIPE_WASM_URL);

    const commonOptions = {
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    };

    try {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: CONFIG.POSE_MODEL_URL, delegate: "GPU" },
        ...commonOptions,
      });
    } catch {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: CONFIG.POSE_MODEL_URL, delegate: "CPU" },
        ...commonOptions,
      });
    }
    this.ready = true;
  }

  detect(videoElement, timestampMs) {
    if (!this.ready || !this.landmarker) {
      return { landmarks: null, worldLandmarks: null };
    }
    const result = this.landmarker.detectForVideo(videoElement, timestampMs);
    return {
      landmarks: result.landmarks?.[0] ?? null,
      worldLandmarks: result.worldLandmarks?.[0] ?? null,
    };
  }

  /**
   * Renders a minimal, high-contrast shoulder-only overlay on the canvas.
   * Color encodes posture state: cyan during calibration, emerald when good, amber on warning, red on alert.
   */
  drawOverlay(canvas, { shoulders, status, expectedMidY = null }) {
    const ctx = canvas.getContext("2d");
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    if (!shoulders) return;

    const { left, right } = shoulders;
    const lx = left.x * width;
    const ly = left.y * height;
    const rx = right.x * width;
    const ry = right.y * height;

    const palette = {
      calibrating: { stroke: "#38bdf8", glow: "rgba(56, 189, 248, 0.35)" },
      good: { stroke: "#22c55e", glow: "rgba(34, 197, 94, 0.35)" },
      warning: { stroke: "#f59e0b", glow: "rgba(245, 158, 11, 0.35)" },
      bad_posture: { stroke: "#ef4444", glow: "rgba(239, 68, 68, 0.45)" },
    };
    const colors = palette[status] || palette.good;

    // Subtle dashed reference line for the perspective-adjusted baseline shoulder height
    if (typeof expectedMidY === "number" && status !== "calibrating") {
      const refY = expectedMidY * height;
      const minX = Math.min(lx, rx) - 24;
      const maxX = Math.max(lx, rx) + 24;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(minX, refY);
      ctx.lineTo(maxX, refY);
      ctx.stroke();
      ctx.restore();
    }

    // Shoulder line
    ctx.save();
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    // Shoulder joint markers
    for (const [x, y] of [
      [lx, ly],
      [rx, ry],
    ]) {
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = colors.stroke;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
