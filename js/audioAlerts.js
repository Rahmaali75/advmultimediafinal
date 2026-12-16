import { CONFIG } from "./config.js";

/**
 * Synthesizes gentle audio alerts using the Web Audio API (no external audio files required).
 */
export class AudioAlerts {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastPlayed = { posture: 0, break: 0 };
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  playPostureAlert(now = Date.now()) {
    if (this.muted || now - this.lastPlayed.posture < CONFIG.AUDIO_COOLDOWN_MS) {
      return;
    }
    this.lastPlayed.posture = now;
    this._playSequence([
      { freq: 520, duration: 0.16, delay: 0 },
      { freq: 440, duration: 0.2, delay: 0.2 },
    ]);
  }

  playBreakAlert(now = Date.now()) {
    if (this.muted || now - this.lastPlayed.break < 60_000) {
      return;
    }
    this.lastPlayed.break = now;
    this._playSequence([
      { freq: 523.25, duration: 0.16, delay: 0 },
      { freq: 659.25, duration: 0.16, delay: 0.18 },
      { freq: 783.99, duration: 0.22, delay: 0.36 },
    ]);
  }

  playCalibrationDone() {
    if (this.muted) {
      return;
    }
    this._playSequence([
      { freq: 587.33, duration: 0.12, delay: 0 },
      { freq: 880, duration: 0.18, delay: 0.14 },
    ]);
  }

  _playSequence(tones) {
    this.unlock();
    if (!this.ctx) return;

    const baseTime = this.ctx.currentTime;
    for (const { freq, duration, delay } of tones) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, baseTime + delay);

      gain.gain.setValueAtTime(0.001, baseTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.14, baseTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, baseTime + delay + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(baseTime + delay);
      osc.stop(baseTime + delay + duration + 0.02);
    }
  }
}
