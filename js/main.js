import { CONFIG } from "./config.js";
import { PostureAnalyzer, extractShoulders } from "./postureAnalyzer.js";
import { PoseDetector } from "./poseDetector.js";
import { AudioAlerts } from "./audioAlerts.js";
import { SessionTracker } from "./sessionTracker.js";

const REASON_MESSAGES = {
  back_slouch: "Straighten your back — your shoulders dropped below your baseline",
  shoulder_shrug: "Relax your shoulders down — you are hunching them upward",
  shoulder_tilt: "Level your shoulders — one shoulder is leaning down",
  forward_hunch: "Pull your shoulders back — you are hunching forward",
  shoulder_curl: "Open your chest — your shoulders are curling inward",
  shoulder_twist: "Square your shoulders — one shoulder is hunched forward",
};

class PostureGuardApp {
  constructor() {
    this.analyzer = new PostureAnalyzer(CONFIG);
    this.detector = new PoseDetector();
    this.audio = new AudioAlerts();
    this.tracker = new SessionTracker();

    // App modes: "setup" | "calibrating" | "monitoring" | "report"
    this.mode = "setup";
    this.stream = null;
    this.rafId = null;
    this.lastVideoTime = -1;
    this.charts = [];

    this._bindDom();
    this._bindEvents();
    this._setView("setup");
  }

  _bindDom() {
    this.el = {
      // Views
      setupView: document.getElementById("setup-view"),
      monitoringView: document.getElementById("monitoring-view"),
      reportView: document.getElementById("report-view"),

      // Setup / Calibration controls
      setupVideoWrap: document.getElementById("setup-video-wrap"),
      setupVideo: document.getElementById("setup-video"),
      setupCanvas: document.getElementById("setup-canvas"),
      cameraPlaceholder: document.getElementById("camera-placeholder"),
      btnSetPosture: document.getElementById("btn-set-posture"),
      calibrationBox: document.getElementById("calibration-box"),
      calibrationBar: document.getElementById("calibration-bar"),
      calibrationText: document.getElementById("calibration-text"),
      setupError: document.getElementById("setup-error"),

      // Monitoring controls
      monitorVideo: document.getElementById("monitor-video"),
      monitorCanvas: document.getElementById("monitor-canvas"),
      statusBanner: document.getElementById("status-banner"),
      statusTitle: document.getElementById("status-title"),
      statusDetail: document.getElementById("status-detail"),
      absenceOverlay: document.getElementById("absence-overlay"),
      metricScore: document.getElementById("metric-score"),
      metricTime: document.getElementById("metric-time"),
      metricBreak: document.getElementById("metric-break"),
      metricTilt: document.getElementById("metric-tilt"),
      metricDrop: document.getElementById("metric-drop"),
      selectSensitivity: document.getElementById("select-sensitivity"),
      btnResetPosture: document.getElementById("btn-reset-posture"),
      btnMute: document.getElementById("btn-mute"),
      btnBreak: document.getElementById("btn-break"),
      btnEndSession: document.getElementById("btn-end-session"),

      // Report view
      reportScore: document.getElementById("report-score"),
      reportDuration: document.getElementById("report-duration"),
      reportGood: document.getElementById("report-good"),
      reportBad: document.getElementById("report-bad"),
      reportAdvice: document.getElementById("report-advice"),
      btnExportCsv: document.getElementById("btn-export-csv"),
      btnNewSession: document.getElementById("btn-new-session"),
      chartBreakdown: document.getElementById("chart-breakdown"),
      chartTimeline: document.getElementById("chart-timeline"),
    };
  }

  _bindEvents() {
    this.el.btnSetPosture.addEventListener("click", () => this.startCalibrationFlow());
    this.el.btnResetPosture.addEventListener("click", () => this.resetGoodPosture());
    this.el.btnBreak.addEventListener("click", () => this.handleBreakTaken());
    this.el.btnEndSession.addEventListener("click", () => this.endSessionAndReport());
    this.el.btnExportCsv.addEventListener("click", () => this.downloadCsv());
    this.el.btnNewSession.addEventListener("click", () => this.startNewSession());
    this.el.btnMute.addEventListener("click", () => this.toggleMute());
    this.el.selectSensitivity.addEventListener("change", (e) => {
      this.analyzer.setSensitivity(e.target.value);
    });
  }

  _setView(viewName) {
    this.el.setupView.classList.toggle("hidden", viewName !== "setup");
    this.el.monitoringView.classList.toggle("hidden", viewName !== "monitoring");
    this.el.reportView.classList.toggle("hidden", viewName !== "report");
  }

  async _ensureCameraAndModel() {
    this.el.setupError.classList.add("hidden");

    if (!this.stream) {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Your browser does not support webcam access.");
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
    }

    // Attach the live stream to whichever video element is active
    for (const video of [this.el.setupVideo, this.el.monitorVideo]) {
      if (video.srcObject !== this.stream) {
        video.srcObject = this.stream;
      }
    }
    await this.el.setupVideo.play().catch(() => {});
    this.el.cameraPlaceholder.classList.add("hidden");

    if (!this.detector.ready) {
      this.el.calibrationText.textContent = "Loading pose detection model...";
      await this.detector.init();
    }
  }

  async startCalibrationFlow() {
    this.audio.unlock();
    this.el.btnSetPosture.disabled = true;
    this.el.calibrationBox.classList.remove("hidden");
    this.el.calibrationBar.style.width = "0%";
    this.el.calibrationText.textContent = "Starting camera...";

    try {
      await this._ensureCameraAndModel();
    } catch (err) {
      this.el.btnSetPosture.disabled = false;
      this.el.calibrationBox.classList.add("hidden");
      this.el.setupError.textContent =
        err.name === "NotAllowedError"
          ? "Camera permission was denied. Please allow webcam access and try again."
          : err.message || "Unable to access webcam. Close other apps using the camera and retry.";
      this.el.setupError.classList.remove("hidden");
      return;
    }

    this.mode = "calibrating";
    this.analyzer.startCalibration(Date.now());
    this.el.calibrationText.textContent = "Hold your upright posture... 0%";
    this._startLoop();
  }

  async resetGoodPosture() {
    this.mode = "setup";
    this.analyzer.resetAll();
    this._setView("setup");
    this.el.absenceOverlay.classList.add("hidden");
    this.el.btnSetPosture.disabled = false;
    this.el.calibrationBox.classList.add("hidden");
    await this.el.setupVideo.play().catch(() => {});
  }

  _enterMonitoringMode() {
    this.mode = "monitoring";
    this.tracker.resetSession();
    this.audio.playCalibrationDone();

    // Completely hide the onboarding instructions & calibration screen, show Monitoring + Reset button
    this._setView("monitoring");
    this.el.monitorVideo.play().catch(() => {});
    this._updateStatusBanner("good", "Good Posture", "Monitoring your shoulders — move your head freely.");
  }

  _startLoop() {
    if (this.rafId !== null) return;
    const step = () => {
      this.rafId = requestAnimationFrame(step);
      this._processCurrentFrame();
    };
    this.rafId = requestAnimationFrame(step);
  }

  _stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _stopCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.el.setupVideo.srcObject = null;
    this.el.monitorVideo.srcObject = null;
  }

  _syncCanvasSize(video, canvas) {
    if (video.videoWidth && video.videoHeight) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
    }
  }

  _processCurrentFrame() {
    if (this.mode !== "calibrating" && this.mode !== "monitoring") return;

    const video = this.mode === "calibrating" ? this.el.setupVideo : this.el.monitorVideo;
    const canvas = this.mode === "calibrating" ? this.el.setupCanvas : this.el.monitorCanvas;

    if (video.readyState < 2 || video.currentTime === this.lastVideoTime) {
      return;
    }
    this.lastVideoTime = video.currentTime;
    this._syncCanvasSize(video, canvas);

    const { landmarks, worldLandmarks } = this.detector.detect(video, performance.now());
    const now = Date.now();

    if (this.mode === "calibrating") {
      this._handleCalibrationFrame(canvas, landmarks, worldLandmarks, now);
    } else if (this.mode === "monitoring") {
      this._handleMonitoringFrame(canvas, landmarks, worldLandmarks, now);
    }
  }

  _handleCalibrationFrame(canvas, landmarks, worldLandmarks, now) {
    const shoulders = extractShoulders(landmarks, worldLandmarks);
    this.detector.drawOverlay(canvas, { shoulders, status: "calibrating" });

    const res = this.analyzer.addCalibrationSample(landmarks, worldLandmarks, now);
    const pct = Math.round(res.progress * 100);
    this.el.calibrationBar.style.width = `${pct}%`;

    if (res.done) {
      this.el.btnSetPosture.disabled = false;
      this.el.calibrationBox.classList.add("hidden");
      this._enterMonitoringMode();
      return;
    }

    if (res.timedOut) {
      this.mode = "setup";
      this.el.btnSetPosture.disabled = false;
      this.el.calibrationBox.classList.add("hidden");
      this.el.setupError.textContent =
        "Could not detect your shoulders clearly. Ensure good lighting with both shoulders in view, then try again.";
      this.el.setupError.classList.remove("hidden");
      return;
    }

    this.el.calibrationText.textContent = res.visible
      ? `Hold your upright posture... ${pct}%`
      : "Position both shoulders clearly in the camera frame...";
  }

  _handleMonitoringFrame(canvas, landmarks, worldLandmarks, now) {
    const analysis = this.analyzer.analyzeFrame(landmarks, worldLandmarks, now);

    this.detector.drawOverlay(canvas, {
      shoulders: analysis.shoulders || null,
      status: analysis.status,
      expectedMidY: analysis.metrics?.expectedMidY ?? null,
    });

    // Requirement 3: Show clearly when user is not visible in the camera frame for 5 seconds
    const isAbsent = analysis.status === "absent";
    this.el.absenceOverlay.classList.toggle("hidden", !isAbsent);

    if (isAbsent) {
      this._updateStatusBanner(
        "absent",
        "Not Visible in Camera Frame",
        "You have been out of view for more than 5 seconds. Return to the frame to resume monitoring."
      );
    } else if (analysis.status === "temporarily_missing") {
      const remaining = Math.max(1, Math.ceil((CONFIG.ABSENCE_THRESHOLD_MS - analysis.absentMs) / 1000));
      this._updateStatusBanner(
        "warning",
        "Shoulders Temporarily Out of View",
        `Keep both shoulders visible (${remaining}s before marking away)...`
      );
    } else if (analysis.status === "bad_posture") {
      const primaryReason = analysis.reasons[0];
      this._updateStatusBanner(
        "bad",
        "Posture Alert — Straighten Up!",
        REASON_MESSAGES[primaryReason] || "Adjust your shoulders and back to your calibrated posture."
      );
      this.audio.playPostureAlert(now);
    } else if (analysis.status === "warning") {
      const primaryReason = analysis.reasons[0];
      const remainingSec = Math.max(1, Math.ceil((CONFIG.BAD_POSTURE_GRACE_MS - analysis.badPostureMs) / 1000));
      this._updateStatusBanner(
        "warning",
        `Adjust Your Shoulders (alert in ${remainingSec}s)`,
        REASON_MESSAGES[primaryReason] || "Return to your calibrated upright posture."
      );
    } else {
      this._updateStatusBanner(
        "good",
        "Good Posture",
        "Shoulders aligned — head movement & camera distance are ignored."
      );
    }

    if (analysis.metrics) {
      this.el.metricTilt.textContent = `${analysis.metrics.tiltDeltaDeg.toFixed(1)}°`;
      this.el.metricDrop.textContent = `${Math.round(Math.abs(analysis.metrics.dropRatio) * 100)}%`;
    }

    // Per-second session logging & live metrics update
    if (this.tracker.recordTick(analysis, now)) {
      this._updateMetricsDisplay(now);
    }
  }

  _updateStatusBanner(tone, title, detail) {
    this.el.statusBanner.dataset.tone = tone;
    this.el.statusTitle.textContent = title;
    this.el.statusDetail.textContent = detail;
  }

  _updateMetricsDisplay(now) {
    this.el.metricScore.textContent = `${this.tracker.getLiveScore()}%`;

    const elapsed = this.tracker.getElapsedSeconds(now);
    this.el.metricTime.textContent = this._formatDuration(elapsed);

    const breakLimitSec = this.tracker.getBreakIntervalMinutes() * 60;
    const sinceBreak = this.tracker.getSecondsSinceBreak(now);
    const remainingSec = Math.max(0, breakLimitSec - sinceBreak);

    if (remainingSec === 0) {
      this.el.metricBreak.textContent = "Break Due!";
      this.el.metricBreak.classList.add("break-due");
      this.audio.playBreakAlert(now);
    } else {
      this.el.metricBreak.textContent = this._formatDuration(remainingSec);
      this.el.metricBreak.classList.remove("break-due");
    }
  }

  handleBreakTaken() {
    this.tracker.markBreakTaken(Date.now());
    this.el.metricBreak.classList.remove("break-due");
    this._updateMetricsDisplay(Date.now());
  }

  toggleMute() {
    const nextMuted = !this.audio.muted;
    this.audio.setMuted(nextMuted);
    this.el.btnMute.textContent = nextMuted ? "Sound: Off" : "Sound: On";
    this.el.btnMute.setAttribute("aria-pressed", String(nextMuted));
  }

  endSessionAndReport() {
    this.mode = "report";
    this._stopLoop();
    this._stopCamera();

    const summary = this.tracker.finalizeSession();
    this._renderReport(summary);
    this._setView("report");
  }

  _renderReport(summary) {
    this.el.reportScore.textContent = summary.score !== null ? `${summary.score}%` : "N/A";
    this.el.reportDuration.textContent = this._formatDuration(summary.totalSeconds);
    this.el.reportGood.textContent = `${summary.goodSeconds}s`;
    this.el.reportBad.textContent = `${summary.badSeconds}s`;

    const adviceLines = [];
    if (summary.needsClinicianAdvice) {
      adviceLines.push(
        "Your posture score has stayed below 50% for 3 consecutive sessions. Consider consulting a physiotherapist and sharing this session report."
      );
    } else if (summary.score !== null && summary.score < CONFIG.ADAPTIVE_SCORE_THRESHOLD) {
      adviceLines.push(
        `Adaptive Care: Because your score was below ${CONFIG.ADAPTIVE_SCORE_THRESHOLD}%, your next session will remind you to take an eye & posture break every ${summary.nextBreakMinutes} minutes.`
      );
    } else {
      adviceLines.push(
        "Great work keeping your shoulders and back aligned. Continue taking 20-20-20 eye breaks during long study sessions."
      );
    }
    this.el.reportAdvice.textContent = adviceLines.join(" ");

    // Destroy any previous Chart.js instances
    for (const ch of this.charts) ch.destroy();
    this.charts = [];

    if (typeof window.Chart === "undefined") return;

    this.charts.push(
      new window.Chart(this.el.chartBreakdown, {
        type: "doughnut",
        data: {
          labels: ["Good Posture", "Slouching / Tilted", "Out of Frame"],
          datasets: [
            {
              data: [summary.goodSeconds, summary.badSeconds, summary.awaySeconds],
              backgroundColor: ["#22c55e", "#ef4444", "#64748b"],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          plugins: {
            legend: { position: "bottom", labels: { color: "#cbd5e1" } },
          },
        },
      })
    );

    this.charts.push(
      new window.Chart(this.el.chartTimeline, {
        type: "bar",
        data: {
          labels: summary.perMinute.map((m) => m.label),
          datasets: [
            {
              label: "Good (s)",
              data: summary.perMinute.map((m) => m.good),
              backgroundColor: "#22c55e",
              borderRadius: 4,
            },
            {
              label: "Slouching (s)",
              data: summary.perMinute.map((m) => m.bad),
              backgroundColor: "#ef4444",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          scales: {
            x: { ticks: { color: "#94a3b8" }, grid: { display: false } },
            y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.12)" } },
          },
          plugins: {
            legend: { position: "bottom", labels: { color: "#cbd5e1" } },
          },
        },
      })
    );
  }

  downloadCsv() {
    const csv = this.tracker.exportCsv();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `postureguard-session-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  startNewSession() {
    this.mode = "setup";
    this.analyzer.resetAll();
    this.tracker.resetSession();
    this.el.cameraPlaceholder.classList.remove("hidden");
    this.el.btnSetPosture.disabled = false;
    this.el.calibrationBox.classList.add("hidden");
    this.el.setupError.classList.add("hidden");
    this._setView("setup");
  }

  _formatDuration(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.postureGuardApp = new PostureGuardApp();
});
