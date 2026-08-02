import { describe, it, expect } from 'vitest';
import core from '../src/core.js';

const {
  RING_CIRCUMFERENCE,
  MODES,
  MODE_CLASS,
  ALL_MODE_CLASSES,
  MODE_LABELS,
  DEFAULT_SETTINGS,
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
} = core;

describe('constants', () => {
  it('RING_CIRCUMFERENCE matches the SVG radius of 120', () => {
    expect(RING_CIRCUMFERENCE).toBeCloseTo(2 * Math.PI * 120, 5);
    expect(RING_CIRCUMFERENCE).toBeCloseTo(753.98, 2);
  });

  it('MODES are frozen and cover the three modes', () => {
    expect(MODES).toEqual({ FOCUS: 'focus', SHORT_BREAK: 'shortBreak', LONG_BREAK: 'longBreak' });
    expect(Object.isFrozen(MODES)).toBe(true);
  });

  it('every mode has a class, label and default duration', () => {
    for (const mode of Object.values(MODES)) {
      expect(MODE_CLASS[mode]).toBeTruthy();
      expect(MODE_LABELS[mode]).toBeTruthy();
      expect(DEFAULT_SETTINGS[mode]).toBeGreaterThan(0);
    }
  });

  it('ALL_MODE_CLASSES lists every class suffix', () => {
    expect(ALL_MODE_CLASSES).toEqual(['focus-mode', 'short-mode', 'long-mode']);
  });

  it('DEFAULT_SETTINGS is frozen with the documented values', () => {
    expect(DEFAULT_SETTINGS).toEqual({ focus: 25, shortBreak: 5, longBreak: 15, longInterval: 4 });
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true);
  });
});

describe('clamp', () => {
  it('passes through in-range integers', () => {
    expect(clamp('30', 1, 120, 25)).toBe(30);
    expect(clamp(10, 1, 60, 5)).toBe(10);
  });

  it('clamps values above the maximum', () => {
    expect(clamp(500, 1, 120, 25)).toBe(120);
    expect(clamp(2, 1, 1, 1)).toBe(1);
  });

  it('treats 0 (a falsy parse result) as the fallback', () => {
    // `parseInt(val) || fallback` means 0 is replaced by the fallback.
    expect(clamp(0, 1, 120, 25)).toBe(25);
    expect(clamp('0', 1, 60, 5)).toBe(5);
  });

  it('uses the fallback for non-numeric input, then clamps it', () => {
    expect(clamp('abc', 1, 120, 25)).toBe(25);
    expect(clamp('', 1, 60, 5)).toBe(5);
    expect(clamp(undefined, 1, 60, 5)).toBe(5);
  });

  it('truncates decimals via parseInt', () => {
    expect(clamp('42.9', 1, 120, 25)).toBe(42);
  });
});

describe('formatTime', () => {
  it('formats minutes and seconds as MM:SS', () => {
    expect(formatTime(1500)).toBe('25:00');
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(5)).toBe('00:05');
    expect(formatTime(65)).toBe('01:05');
    expect(formatTime(3599)).toBe('59:59');
  });

  it('handles counts beyond an hour without a leading hour field', () => {
    expect(formatTime(3600)).toBe('60:00');
  });

  it('never renders negative time', () => {
    expect(formatTime(-10)).toBe('00:00');
  });

  it('floors fractional seconds', () => {
    expect(formatTime(59.9)).toBe('00:59');
  });
});

describe('getModeClass / isValidMode / normalizeMode', () => {
  it('maps each mode to its CSS suffix', () => {
    expect(getModeClass(MODES.FOCUS)).toBe('focus-mode');
    expect(getModeClass(MODES.SHORT_BREAK)).toBe('short-mode');
    expect(getModeClass(MODES.LONG_BREAK)).toBe('long-mode');
  });

  it('falls back to the focus class for unknown modes', () => {
    expect(getModeClass('nope')).toBe('focus-mode');
    expect(getModeClass(undefined)).toBe('focus-mode');
  });

  it('validates known vs unknown modes', () => {
    expect(isValidMode(MODES.SHORT_BREAK)).toBe(true);
    expect(isValidMode('bogus')).toBe(false);
    expect(isValidMode('')).toBe(false);
  });

  it('normalizes unknown modes to focus and leaves valid ones intact', () => {
    expect(normalizeMode(MODES.LONG_BREAK)).toBe(MODES.LONG_BREAK);
    expect(normalizeMode('bogus')).toBe(MODES.FOCUS);
    expect(normalizeMode(null)).toBe(MODES.FOCUS);
  });
});

describe('computeRingOffset', () => {
  it('is 0 at the start (full ring, remaining === total)', () => {
    expect(computeRingOffset(1500, 1500)).toBeCloseTo(0, 5);
  });

  it('is the full circumference when nothing remains', () => {
    expect(computeRingOffset(0, 1500)).toBeCloseTo(RING_CIRCUMFERENCE, 5);
  });

  it('is half the circumference at the midpoint', () => {
    expect(computeRingOffset(750, 1500)).toBeCloseTo(RING_CIRCUMFERENCE / 2, 5);
  });

  it('treats an empty timer (total <= 0) as a full ring', () => {
    expect(computeRingOffset(0, 0)).toBeCloseTo(0, 5);
  });

  it('honors a custom circumference', () => {
    expect(computeRingOffset(0, 100, 400)).toBe(400);
    expect(computeRingOffset(25, 100, 400)).toBe(300);
  });
});

describe('parseSettings / serializeSettings', () => {
  it('returns a fresh copy of the defaults for empty input', () => {
    const s = parseSettings(null);
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s).not.toBe(DEFAULT_SETTINGS);
  });

  it('merges stored values over the defaults', () => {
    const s = parseSettings(JSON.stringify({ focus: 50 }));
    expect(s).toEqual({ ...DEFAULT_SETTINGS, focus: 50 });
  });

  it('falls back to defaults on malformed JSON', () => {
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips through serializeSettings', () => {
    const custom = { focus: 40, shortBreak: 8, longBreak: 20, longInterval: 3 };
    expect(parseSettings(serializeSettings(custom))).toEqual(custom);
  });
});

describe('clampSettings', () => {
  it('clamps every field into its allowed range', () => {
    expect(clampSettings({ focus: 999, shortBreak: 2, longBreak: 1000, longInterval: 50 }))
      .toEqual({ focus: 120, shortBreak: 2, longBreak: 60, longInterval: 10 });
  });

  it('treats 0 as invalid and applies the per-field fallback', () => {
    expect(clampSettings({ focus: 0, shortBreak: 0, longBreak: 0, longInterval: 0 }))
      .toEqual(clampSettings({}));
  });

  it('accepts string inputs from the form fields', () => {
    expect(clampSettings({ focus: '30', shortBreak: '7', longBreak: '18', longInterval: '2' }))
      .toEqual({ focus: 30, shortBreak: 7, longBreak: 18, longInterval: 2 });
  });

  it('uses per-field fallbacks for invalid or missing values', () => {
    expect(clampSettings({})).toEqual({
      focus: SETTING_BOUNDS.focus.fallback,
      shortBreak: SETTING_BOUNDS.shortBreak.fallback,
      longBreak: SETTING_BOUNDS.longBreak.fallback,
      longInterval: SETTING_BOUNDS.longInterval.fallback,
    });
    expect(clampSettings(null)).toEqual(clampSettings({}));
    expect(clampSettings({ focus: 'abc' }).focus).toBe(25);
  });
});

describe('parseToday / serializeToday', () => {
  const today = new Date().toDateString();

  it('returns the stored count when the date matches today', () => {
    expect(parseToday(serializeToday(5, today), today)).toBe(5);
  });

  it('returns 0 when the stored date is a different day', () => {
    const stored = serializeToday(9, 'Mon Jan 01 2001');
    expect(parseToday(stored, today)).toBe(0);
  });

  it('returns 0 for empty or malformed input', () => {
    expect(parseToday(null, today)).toBe(0);
    expect(parseToday('', today)).toBe(0);
    expect(parseToday('{broken', today)).toBe(0);
  });
});

describe('isLongBreakDue', () => {
  it('is true only on multiples of the interval (and never at zero)', () => {
    expect(isLongBreakDue(0, 4)).toBe(false);
    expect(isLongBreakDue(4, 4)).toBe(true);
    expect(isLongBreakDue(8, 4)).toBe(true);
    expect(isLongBreakDue(3, 4)).toBe(false);
    expect(isLongBreakDue(5, 4)).toBe(false);
  });

  it('respects a custom interval', () => {
    expect(isLongBreakDue(2, 2)).toBe(true);
    expect(isLongBreakDue(3, 2)).toBe(false);
  });
});

describe('nextModeAfterComplete', () => {
  it('goes to a short break after a non-interval focus session', () => {
    expect(nextModeAfterComplete(MODES.FOCUS, 1, 4)).toBe(MODES.SHORT_BREAK);
    expect(nextModeAfterComplete(MODES.FOCUS, 3, 4)).toBe(MODES.SHORT_BREAK);
  });

  it('goes to a long break after the interval-th focus session', () => {
    expect(nextModeAfterComplete(MODES.FOCUS, 4, 4)).toBe(MODES.LONG_BREAK);
    expect(nextModeAfterComplete(MODES.FOCUS, 8, 4)).toBe(MODES.LONG_BREAK);
  });

  it('returns to focus after any break', () => {
    expect(nextModeAfterComplete(MODES.SHORT_BREAK, 4, 4)).toBe(MODES.FOCUS);
    expect(nextModeAfterComplete(MODES.LONG_BREAK, 8, 4)).toBe(MODES.FOCUS);
  });
});
