export const SENSITIVITY_PRESETS = {
  low: {
    SHOULDER_TILT_DEG_THRESHOLD: 6.5,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.10,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.11,
    TORSO_FORWARD_DEG_THRESHOLD: 10.5,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.11,
    SHOULDER_TWIST_DEG_THRESHOLD: 16.0,
  },
  medium: {
    SHOULDER_TILT_DEG_THRESHOLD: 4.5,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.068,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.08,
    TORSO_FORWARD_DEG_THRESHOLD: 6.5,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.075,
    SHOULDER_TWIST_DEG_THRESHOLD: 12.0,
  },
  high: {
    SHOULDER_TILT_DEG_THRESHOLD: 3.2,
    SHOULDER_DROP_RATIO_THRESHOLD: 0.048,
    SHOULDER_SHRUG_RATIO_THRESHOLD: 0.058,
    TORSO_FORWARD_DEG_THRESHOLD: 4.5,
    SHOULDER_CURL_RATIO_THRESHOLD: 0.052,
    SHOULDER_TWIST_DEG_THRESHOLD: 9.0,
  },
};

export const CONFIG = {
  // Calibration (skips initial settle frames, then uses trimmed median for a noise-free baseline)
  CALIBRATION_WARMUP_FRAMES: 6,
  CALIBRATION_SAMPLES: 35,
  CALIBRATION_TIMEOUT_MS: 30_000,
  MIN_SHOULDER_VISIBILITY: 0.55,
  FRAME_EDGE_MARGIN: 0.02,

  // Adaptive low-pass smoothing (low alpha suppresses jitter when still; high alpha tracks bends fast)
  SMOOTHING_MIN_ALPHA: 0.18,
  SMOOTHING_MAX_ALPHA: 0.58,

  // Hysteresis factor: once bad posture is triggered, user must straighten below 78% of threshold to clear
  HYSTERESIS_EXIT_FACTOR: 0.78,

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

  // MediaPipe Pose Landmarker "full" model (higher shoulder & 3D depth accuracy, runs 100% locally)
  MEDIAPIPE_WASM_URL: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm",
  POSE_MODEL_URL:
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",

  // Landmark indices (MediaPipe Pose 33-point topology — shoulders only)
  LANDMARK_LEFT_SHOULDER: 11,
  LANDMARK_RIGHT_SHOULDER: 12,
};
