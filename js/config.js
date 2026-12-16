export const SENSITIVITY_PRESETS = {
  low: {
    SHOULDER_TILT_DEG_THRESHOLD: 7.0,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.11,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.12,
    TORSO_FORWARD_DEG_THRESHOLD: 11.0,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.12,
  },
  medium: {
    SHOULDER_TILT_DEG_THRESHOLD: 5.0,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.075,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.085,
    TORSO_FORWARD_DEG_THRESHOLD: 7.0,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.08,
  },
  high: {
    SHOULDER_TILT_DEG_THRESHOLD: 3.5,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.05,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.06,
    TORSO_FORWARD_DEG_THRESHOLD: 5.0,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.055,
  },
};

export const CONFIG = {
  // Calibration
  CALIBRATION_SAMPLES: 35,
  CALIBRATION_TIMEOUT_MS: 30_000,
  MIN_SHOULDER_VISIBILITY: 0.5,
  FRAME_EDGE_MARGIN: 0.02,

  // Smoothing (Exponential Moving Average: lower = smoother, higher = faster)
  SMOOTHING_ALPHA: 0.4,

  // Default sensitivity ("medium") — distance-invariant shoulder thresholds (head ignored)
  ...SENSITIVITY_PRESETS.medium,

  // Timing rules
  BAD_POSTURE_GRACE_MS: 3_000,            // 3 seconds of continuous slouching before audio/red alert
  ABSENCE_THRESHOLD_MS: 5_000,            // 5 seconds out of frame before showing "not visible"
  AUDIO_COOLDOWN_MS: 10_000,              // Minimum gap between repeated posture alert tones

  // 20-20-20 Eye-break & adaptive care rules (from PostureGuard report)
  DEFAULT_BREAK_MINUTES: 20,
  ADAPTIVE_BREAK_MINUTES: 15,
  ADAPTIVE_SCORE_THRESHOLD: 60,
  ESCALATION_SCORE_THRESHOLD: 50,
  ESCALATION_SESSIONS_COUNT: 3,

  // MediaPipe Pose Landmarker (runs 100% locally in browser via WebAssembly)
  MEDIAPIPE_WASM_URL: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm",
  POSE_MODEL_URL:
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",

  // Landmark indices (MediaPipe Pose 33-point topology — shoulders only)
  LANDMARK_LEFT_SHOULDER: 11,
  LANDMARK_RIGHT_SHOULDER: 12,
};
