/**
 * Single source of truth for every user setting: defaults, limits, and validation.
 * Used by the extension host (reading VS Code configuration) AND to validate values coming back from the
 * Settings page, so a compromised webview can never write an out-of-range or unknown setting.
 * A unit test keeps this file and package.json's contributes.configuration in sync.
 */

export type SettingSpec =
  | { type: 'number'; default: number; min: number; max: number; step: number }
  | { type: 'boolean'; default: boolean }
  | { type: 'enum'; default: string; values: string[] }
  | { type: 'time'; default: string };

export const SETTINGS_SPEC = {
  dailyGoalMinutes: { type: 'number', default: 120, min: 5, max: 1440, step: 5 },
  weeklyGoalHours: { type: 'number', default: 10, min: 1, max: 168, step: 1 },
  streakMinMinutes: { type: 'number', default: 10, min: 1, max: 1440, step: 1 },
  idleDetection: { type: 'boolean', default: true },
  idleTimeoutSeconds: { type: 'number', default: 120, min: 15, max: 3600, step: 15 },
  countReadingAsActivity: { type: 'boolean', default: true },
  showStatusBar: { type: 'boolean', default: true },
  'workingHours.enabled': { type: 'boolean', default: false },
  'workingHours.start': { type: 'time', default: '09:00' },
  'workingHours.end': { type: 'time', default: '18:00' },
  'focus.focusMinutes': { type: 'number', default: 25, min: 1, max: 180, step: 1 },
  'focus.shortBreakMinutes': { type: 'number', default: 5, min: 1, max: 60, step: 1 },
  'focus.longBreakMinutes': { type: 'number', default: 15, min: 1, max: 120, step: 1 },
  'focus.sessionsBeforeLongBreak': { type: 'number', default: 4, min: 2, max: 10, step: 1 },
  'focus.autoStartBreaks': { type: 'boolean', default: true },
  'notifications.focus': { type: 'boolean', default: true },
  'notifications.achievements': { type: 'boolean', default: true },
  'notifications.goal': { type: 'boolean', default: true },
  'dashboard.defaultRange': { type: 'enum', default: 'week', values: ['day', 'week', 'month'] },
  'dashboard.showRecentFiles': { type: 'boolean', default: true }
} satisfies Record<string, SettingSpec>;

export type SettingKey = keyof typeof SETTINGS_SPEC;
export type SettingValue = number | boolean | string;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isSettingKey(key: unknown): key is SettingKey {
  return typeof key === 'string' && Object.hasOwn(SETTINGS_SPEC, key);
}

export function coerceSetting(spec: SettingSpec, value: unknown): { ok: true; value: SettingValue } | { ok: false } {
  switch (spec.type) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { ok: false };
      }
      return { ok: true, value: Math.min(spec.max, Math.max(spec.min, Math.round(value))) };
    case 'boolean':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false };
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value) ? { ok: true, value } : { ok: false };
    case 'time':
      return typeof value === 'string' && TIME_PATTERN.test(value) ? { ok: true, value } : { ok: false };
  }
}

export function settingOrDefault(key: SettingKey, raw: unknown): SettingValue {
  const spec: SettingSpec = SETTINGS_SPEC[key];
  const result = coerceSetting(spec, raw);
  return result.ok ? result.value : spec.default;
}

export type RangeId = 'day' | 'week' | 'month';

export interface DevGlowSettings {
  dailyGoalMinutes: number;
  weeklyGoalHours: number;
  streakMinMinutes: number;
  idleDetection: boolean;
  idleTimeoutSeconds: number;
  countReadingAsActivity: boolean;
  showStatusBar: boolean;
  workingHours: { enabled: boolean; start: string; end: string };
  focus: { focusMinutes: number; shortBreakMinutes: number; longBreakMinutes: number; sessionsBeforeLongBreak: number; autoStartBreaks: boolean };
  notifications: { focus: boolean; achievements: boolean; goal: boolean };
  dashboard: { defaultRange: RangeId; showRecentFiles: boolean };
}

export function flatSettings(read: (key: SettingKey) => unknown): Record<SettingKey, SettingValue> {
  const out = {} as Record<SettingKey, SettingValue>;
  for (const key of Object.keys(SETTINGS_SPEC) as SettingKey[]) {
    out[key] = settingOrDefault(key, read(key));
  }
  return out;
}

export function buildSettings(flat: Record<SettingKey, SettingValue>): DevGlowSettings {
  return {
    dailyGoalMinutes: flat.dailyGoalMinutes as number,
    weeklyGoalHours: flat.weeklyGoalHours as number,
    streakMinMinutes: flat.streakMinMinutes as number,
    idleDetection: flat.idleDetection as boolean,
    idleTimeoutSeconds: flat.idleTimeoutSeconds as number,
    countReadingAsActivity: flat.countReadingAsActivity as boolean,
    showStatusBar: flat.showStatusBar as boolean,
    workingHours: {
      enabled: flat['workingHours.enabled'] as boolean,
      start: flat['workingHours.start'] as string,
      end: flat['workingHours.end'] as string
    },
    focus: {
      focusMinutes: flat['focus.focusMinutes'] as number,
      shortBreakMinutes: flat['focus.shortBreakMinutes'] as number,
      longBreakMinutes: flat['focus.longBreakMinutes'] as number,
      sessionsBeforeLongBreak: flat['focus.sessionsBeforeLongBreak'] as number,
      autoStartBreaks: flat['focus.autoStartBreaks'] as boolean
    },
    notifications: {
      focus: flat['notifications.focus'] as boolean,
      achievements: flat['notifications.achievements'] as boolean,
      goal: flat['notifications.goal'] as boolean
    },
    dashboard: {
      defaultRange: flat['dashboard.defaultRange'] as RangeId,
      showRecentFiles: flat['dashboard.showRecentFiles'] as boolean
    }
  };
}

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** True when tracking is allowed at `at`. Supports ranges that wrap midnight (e.g. 22:00–02:00). */
export function withinWorkingHours(hours: DevGlowSettings['workingHours'], at: Date): boolean {
  if (!hours.enabled) {
    return true;
  }
  const start = toMinutes(hours.start);
  const end = toMinutes(hours.end);
  const now = at.getHours() * 60 + at.getMinutes();
  if (start === end) {
    return true;
  }
  return start < end ? now >= start && now < end : now >= start || now < end;
}
