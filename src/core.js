/**
 * Pomodoro core logic.
 *
 * Pure, DOM-independent functions and constants shared between the browser
 * app (index.html) and the unit tests. Exposed as a UMD module so it works
 * both as a classic <script> tag (window.PomodoroCore) and via
 * require()/import in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PomodoroCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────
  const RING_CIRCUMFERENCE = 2 * Math.PI * 120; // ≈753.98

  const MODES = Object.freeze({
    FOCUS: 'focus',
    SHORT_BREAK: 'shortBreak',
    LONG_BREAK: 'longBreak',
  });

  // Mode → CSS class suffix (HTML uses 'focus-mode', CSS uses 'short-mode' etc.)
  const MODE_CLASS = {
    [MODES.FOCUS]: 'focus-mode',
    [MODES.SHORT_BREAK]: 'short-mode',
    [MODES.LONG_BREAK]: 'long-mode',
  };

  const ALL_MODE_CLASSES = Object.values(MODE_CLASS);

  const MODE_LABELS = {
    [MODES.FOCUS]: '🎯 专注',
    [MODES.SHORT_BREAK]: '☕ 短休',
    [MODES.LONG_BREAK]: '🌿 长休',
  };

  const MODE_RUNNING_LABELS = {
    [MODES.FOCUS]: '🎯 专注中…',
    [MODES.SHORT_BREAK]: '☕ 休息中…',
    [MODES.LONG_BREAK]: '🌿 放松中…',
  };

  const COMPLETE_TITLES = {
    [MODES.FOCUS]: '专注时间结束！',
    [MODES.SHORT_BREAK]: '休息结束！',
    [MODES.LONG_BREAK]: '长休结束！',
  };

  const COMPLETE_BODIES = {
    [MODES.FOCUS]: '太棒了！休息一下吧 🍅',
    [MODES.SHORT_BREAK]: '准备好继续专注了吗？',
    [MODES.LONG_BREAK]: '长休结束，元气满满！',
  };

  const DEFAULT_SETTINGS = Object.freeze({
    focus: 25,
    shortBreak: 5,
    longBreak: 15,
    longInterval: 4,
  });

  const SETTINGS_STORAGE_KEY = 'pomodoro_settings';
  const TODAY_STORAGE_KEY = 'pomodoro_today';

  // Per-field clamp bounds and fallbacks used by the settings panel.
  const SETTING_BOUNDS = Object.freeze({
    focus: { min: 1, max: 120, fallback: 25 },
    shortBreak: { min: 1, max: 60, fallback: 5 },
    longBreak: { min: 1, max: 60, fallback: 15 },
    longInterval: { min: 1, max: 10, fallback: 4 },
  });

  // ── Helpers ────────────────────────────────────────────────────

  /** Clamp `val` (parsed as an int) into [min, max], using `fallback` when NaN. */
  function clamp(val, min, max, fallback) {
    return Math.max(min, Math.min(max, parseInt(val, 10) || fallback));
  }

  /** Format a non-negative second count as "MM:SS". */
  function formatTime(secs) {
    const safe = Math.max(0, Math.floor(Number(secs) || 0));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  /** Resolve a mode to its CSS class suffix, defaulting to focus. */
  function getModeClass(mode) {
    return MODE_CLASS[mode] || MODE_CLASS[MODES.FOCUS];
  }

  /** Return true when `mode` is one of the known modes. */
  function isValidMode(mode) {
    return Object.prototype.hasOwnProperty.call(MODE_CLASS, mode);
  }

  /** Normalize an arbitrary value to a valid mode string (default focus). */
  function normalizeMode(mode) {
    return isValidMode(mode) ? mode : MODES.FOCUS;
  }

  /**
   * SVG ring stroke-dashoffset for the given remaining/total seconds.
   * An empty (total <= 0) timer renders as a full ring (offset 0).
   */
  function computeRingOffset(remaining, total, circumference) {
    const c = typeof circumference === 'number' ? circumference : RING_CIRCUMFERENCE;
    const fraction = total > 0 ? remaining / total : 1;
    return c * (1 - fraction);
  }

  // ── Settings persistence (pure parse/serialize) ────────────────

  /** Merge a raw JSON settings string over the defaults; tolerant of bad input. */
  function parseSettings(raw) {
    try {
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (_) {
      /* fall through to defaults */
    }
    return { ...DEFAULT_SETTINGS };
  }

  /** Serialize a settings object to its stored JSON representation. */
  function serializeSettings(settings) {
    return JSON.stringify(settings);
  }

  /** Clamp a raw settings input object into valid, saveable settings. */
  function clampSettings(input) {
    const src = input || {};
    const out = {};
    for (const key of Object.keys(SETTING_BOUNDS)) {
      const b = SETTING_BOUNDS[key];
      out[key] = clamp(src[key], b.min, b.max, b.fallback);
    }
    return out;
  }

  // ── Today's tomato counter persistence ─────────────────────────

  /**
   * Parse the stored "today" payload, returning the count only when it matches
   * `todayStr` (so a new day resets to 0). Tolerant of malformed input.
   */
  function parseToday(raw, todayStr) {
    try {
      if (raw) {
        const data = JSON.parse(raw);
        if (data && data.date === todayStr) return data.count;
      }
    } catch (_) {
      /* fall through to 0 */
    }
    return 0;
  }

  /** Serialize a tomato count for a given day string. */
  function serializeToday(count, todayStr) {
    return JSON.stringify({ date: todayStr, count });
  }

  // ── Session flow ───────────────────────────────────────────────

  /** True when the just-completed focus count triggers a long break. */
  function isLongBreakDue(completedPomodoros, longInterval) {
    return completedPomodoros > 0 && completedPomodoros % longInterval === 0;
  }

  /**
   * Determine the next mode after a timer completes.
   * After a break → focus. After focus → long or short break depending on count.
   */
  function nextModeAfterComplete(currentMode, completedPomodoros, longInterval) {
    if (currentMode !== MODES.FOCUS) return MODES.FOCUS;
    return isLongBreakDue(completedPomodoros, longInterval)
      ? MODES.LONG_BREAK
      : MODES.SHORT_BREAK;
  }

  return {
    RING_CIRCUMFERENCE,
    MODES,
    MODE_CLASS,
    ALL_MODE_CLASSES,
    MODE_LABELS,
    MODE_RUNNING_LABELS,
    COMPLETE_TITLES,
    COMPLETE_BODIES,
    DEFAULT_SETTINGS,
    SETTINGS_STORAGE_KEY,
    TODAY_STORAGE_KEY,
    SETTING_BOUNDS,
    clamp,
    formatTime,
    getModeClass,
    isValidMode,
    normalizeMode,
    computeRingOffset,
    parseSettings,
    serializeSettings,
    clampSettings,
    parseToday,
    serializeToday,
    isLongBreakDue,
    nextModeAfterComplete,
  };
});
