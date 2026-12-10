import { addDays, DAY_KEY_PATTERN, dayKey, parseDayKey } from '../core/dates';
import { canonicalLanguage } from '../core/languages';

/**
 * Persisted shape, stored under one globalState key.
 * v2 adds projects, focus sessions, achievements, lifetime totals and meta. sanitize() upgrades v1 data in place.
 */
export const SCHEMA_VERSION = 2;
export const MAX_FILES_PER_DAY = 500;
export const MAX_PROJECTS = 200;
export const MAX_FOCUS_SESSIONS = 2000;
export const RETAIN_DAYS = 400;
export const RETAIN_FILE_DETAIL_DAYS = 30;
export const NO_PROJECT_KEY = '__none__';

export interface FileActivity {
  edits: number;
  lastEdit: number; // epoch ms
  language: string;
}

export interface DayRecord {
  seconds: number;
  hours: number[]; // 24 buckets of active seconds, local time
  languages: Record<string, number>; // active seconds per canonical language id
  projects: Record<string, number>; // active seconds per project key
  files: Record<string, FileActivity>; // keyed by absolute file path
}

export interface ProjectMeta {
  name: string;
  path: string;
  firstSeen: number;
}

export interface FocusSessionRecord {
  id: string;
  start: number; // epoch ms
  end: number;
  plannedSeconds: number;
  actualSeconds: number;
  completed: boolean;
  project: string;
}

export interface ActivityData {
  version: number;
  days: Record<string, DayRecord>;
  projects: Record<string, ProjectMeta>;
  focusSessions: FocusSessionRecord[];
  achievements: Record<string, number>; // id → unlocked at (epoch ms)
  lifetimeSeconds: number; // survives pruning of old days
  firstActiveAt: number;
  meta: { paused: boolean; goalNotifiedDay: string; achievementsSeeded: boolean };
}

export const emptyDay = (): DayRecord => ({
  seconds: 0,
  hours: new Array<number>(24).fill(0),
  languages: {},
  projects: {},
  files: {}
});

export const emptyData = (): ActivityData => ({
  version: SCHEMA_VERSION,
  days: {},
  projects: {},
  focusSessions: [],
  achievements: {},
  lifetimeSeconds: 0,
  firstActiveAt: 0,
  meta: { paused: false, goalNotifiedDay: '', achievementsSeeded: false }
});

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Rebuilds a trusted structure from untrusted stored data. Anything malformed is dropped, never thrown on. */
export function sanitize(raw: unknown): ActivityData {
  const result = emptyData();
  if (!isRecord(raw)) {
    return result;
  }

  if (isRecord(raw.days)) {
    for (const [key, value] of Object.entries(raw.days)) {
      if (!DAY_KEY_PATTERN.test(key) || !isRecord(value)) {
        continue;
      }
      const day = emptyDay();
      day.seconds = num(value.seconds);
      if (Array.isArray(value.hours)) {
        for (let i = 0; i < 24; i++) {
          day.hours[i] = num(value.hours[i]);
        }
      }
      if (isRecord(value.languages)) {
        for (const [lang, secs] of Object.entries(value.languages)) {
          if (!UNSAFE_KEYS.has(lang)) {
            const id = canonicalLanguage(lang); // merges legacy ids such as typescriptreact
            day.languages[id] = (day.languages[id] ?? 0) + num(secs);
          }
        }
      }
      if (isRecord(value.projects)) {
        for (const [project, secs] of Object.entries(value.projects)) {
          if (!UNSAFE_KEYS.has(project)) {
            day.projects[project] = num(secs);
          }
        }
      }
      if (isRecord(value.files)) {
        for (const [path, f] of Object.entries(value.files)) {
          if (UNSAFE_KEYS.has(path) || !isRecord(f) || Object.keys(day.files).length >= MAX_FILES_PER_DAY) {
            continue;
          }
          day.files[path] = { edits: num(f.edits), lastEdit: num(f.lastEdit), language: str(f.language, 'plaintext') };
        }
      }
      result.days[key] = day;
    }
  }

  if (isRecord(raw.projects)) {
    for (const [key, value] of Object.entries(raw.projects)) {
      if (UNSAFE_KEYS.has(key) || !isRecord(value) || Object.keys(result.projects).length >= MAX_PROJECTS) {
        continue;
      }
      result.projects[key] = { name: str(value.name, 'Unknown project'), path: str(value.path), firstSeen: num(value.firstSeen) };
    }
  }

  if (Array.isArray(raw.focusSessions)) {
    for (const s of raw.focusSessions) {
      if (!isRecord(s) || typeof s.id !== 'string' || num(s.start) === 0) {
        continue;
      }
      result.focusSessions.push({
        id: s.id,
        start: num(s.start),
        end: num(s.end),
        plannedSeconds: num(s.plannedSeconds),
        actualSeconds: num(s.actualSeconds),
        completed: s.completed === true,
        project: str(s.project)
      });
    }
    result.focusSessions = result.focusSessions.slice(-MAX_FOCUS_SESSIONS);
  }

  if (isRecord(raw.achievements)) {
    for (const [id, at] of Object.entries(raw.achievements)) {
      if (!UNSAFE_KEYS.has(id) && num(at) > 0) {
        result.achievements[id] = num(at);
      }
    }
  }

  // Lifetime total: v1 data has none, so derive it once from the days we hold.
  const daySum = Object.values(result.days).reduce((sum, d) => sum + d.seconds, 0);
  result.lifetimeSeconds = Math.max(num(raw.lifetimeSeconds), daySum);
  const earliest = Object.keys(result.days).filter(k => result.days[k].seconds > 0).sort()[0];
  result.firstActiveAt = num(raw.firstActiveAt) || (earliest ? parseDayKey(earliest).getTime() : 0);

  if (isRecord(raw.meta)) {
    result.meta = {
      paused: raw.meta.paused === true,
      goalNotifiedDay: str(raw.meta.goalNotifiedDay),
      achievementsSeeded: raw.meta.achievementsSeeded === true
    };
  }
  return result;
}

/** Keeps storage bounded: drops very old days and per-file detail for older ones. Returns true if anything changed. */
export function prune(data: ActivityData, todayKey: string): boolean {
  let changed = false;
  const oldest = addDays(todayKey, -RETAIN_DAYS);
  const detailCutoff = addDays(todayKey, -RETAIN_FILE_DETAIL_DAYS);
  for (const key of Object.keys(data.days)) {
    if (key < oldest) {
      delete data.days[key];
      changed = true;
    } else if (key < detailCutoff && Object.keys(data.days[key].files).length > 0) {
      data.days[key].files = {};
      changed = true;
    }
  }
  const before = data.focusSessions.length;
  data.focusSessions = data.focusSessions.filter(s => dayKey(new Date(s.start)) >= oldest);
  if (data.focusSessions.length !== before) {
    changed = true;
  }
  return changed;
}
