import { CONFIG } from "./config.js";

const HISTORY_KEY = "postureguard_score_history_v1";

/**
 * Tracks per-second session posture logs, computes scores, manages adaptive break intervals,
 * and exports session data as CSV.
 */
export class SessionTracker {
  constructor() {
    this.history = this._loadHistory();
    this.resetSession();
  }

  resetSession() {
    this.startedAt = Date.now();
    this.lastLogAt = 0;
    this.lastBreakAt = Date.now();
    this.records = [];
  }

  getBreakIntervalMinutes() {
    if (this.history.length > 0 && this.history[this.history.length - 1] < CONFIG.ADAPTIVE_SCORE_THRESHOLD) {
      return CONFIG.ADAPTIVE_BREAK_MINUTES;
    }
    return CONFIG.DEFAULT_BREAK_MINUTES;
  }

  markBreakTaken(now = Date.now()) {
    this.lastBreakAt = now;
  }

  getSecondsSinceBreak(now = Date.now()) {
    return Math.max(0, Math.floor((now - this.lastBreakAt) / 1000));
  }

  getElapsedSeconds(now = Date.now()) {
    return Math.max(0, Math.floor((now - this.startedAt) / 1000));
  }

  /**
   * Logs at most one record per second for clean time-series analytics.
   */
  recordTick(analysis, now = Date.now()) {
    if (now - this.lastLogAt < 1000) {
      return false;
    }
    this.lastLogAt = now;

    const timestamp = new Date(now).toTimeString().slice(0, 8);
    const visible = analysis.visible ? 1 : 0;
    const badPosture = analysis.visible && analysis.isBadPosture ? 1 : 0;
    const absent = analysis.status === "absent" ? 1 : 0;

    this.records.push({
      second: this.records.length,
      timestamp,
      visible,
      badPosture,
      absent,
      reasons: analysis.reasons || [],
    });
    return true;
  }

  getLiveScore() {
    const visibleRecords = this.records.filter((r) => r.visible === 1);
    if (visibleRecords.length === 0) return 100;
    const goodCount = visibleRecords.filter((r) => r.badPosture === 0).length;
    return Math.round((100 * goodCount) / visibleRecords.length);
  }

  finalizeSession() {
    const totalSeconds = this.records.length;
    const visibleRecords = this.records.filter((r) => r.visible === 1);
    const goodSeconds = visibleRecords.filter((r) => r.badPosture === 0).length;
    const badSeconds = visibleRecords.filter((r) => r.badPosture === 1).length;
    const awaySeconds = totalSeconds - visibleRecords.length;

    const score = visibleRecords.length > 0 ? Math.round((100 * goodSeconds) / visibleRecords.length) : null;

    if (score !== null && visibleRecords.length >= 5) {
      this.history.push(score);
      this._saveHistory();
    }

    const recent = this.history.slice(-CONFIG.ESCALATION_SESSIONS_COUNT);
    const needsClinicianAdvice =
      recent.length >= CONFIG.ESCALATION_SESSIONS_COUNT &&
      recent.every((s) => s < CONFIG.ESCALATION_SCORE_THRESHOLD);

    // Aggregate bad-posture seconds per minute for the bar chart
    const minutesMap = new Map();
    for (const r of this.records) {
      const minute = Math.floor(r.second / 60) + 1;
      if (!minutesMap.has(minute)) {
        minutesMap.set(minute, { good: 0, bad: 0 });
      }
      if (r.visible) {
        if (r.badPosture) minutesMap.get(minute).bad += 1;
        else minutesMap.get(minute).good += 1;
      }
    }

    const perMinute = Array.from(minutesMap.entries()).map(([minute, counts]) => ({
      label: `Min ${minute}`,
      ...counts,
    }));

    return {
      totalSeconds,
      goodSeconds,
      badSeconds,
      awaySeconds,
      score,
      perMinute,
      needsClinicianAdvice,
      nextBreakMinutes: this.getBreakIntervalMinutes(),
    };
  }

  exportCsv() {
    const header = "time,visible,bad_posture,absent,reasons\n";
    const rows = this.records
      .map((r) => `${r.timestamp},${r.visible},${r.badPosture},${r.absent},"${r.reasons.join(";")}"`)
      .join("\n");
    return header + rows;
  }

  _loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((n) => Number.isFinite(n)) : [];
    } catch {
      return [];
    }
  }

  _saveHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history.slice(-30)));
    } catch {
      // Ignore storage quota errors in private browsing modes
    }
  }
}
