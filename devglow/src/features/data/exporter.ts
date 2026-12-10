import { dayKey } from '../../core/dates';
import { ActivityData } from '../../data/model';
import { projectNames } from '../activity/stats';

/** Prevents spreadsheet formula injection from folder names, then quotes per RFC 4180. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Long-format CSV: one measurement per row, so it pivots cleanly in any spreadsheet.
 * Columns: date, metric, name, value. All time values are seconds.
 */
export function buildCsv(data: ActivityData): string {
  const names = projectNames(data.projects);
  const rows: (string | number)[][] = [['date', 'metric', 'name', 'value']];

  const focusByDay = new Map<string, { completed: number; seconds: number }>();
  for (const s of data.focusSessions) {
    const key = dayKey(new Date(s.start));
    const entry = focusByDay.get(key) ?? { completed: 0, seconds: 0 };
    entry.seconds += s.actualSeconds;
    entry.completed += s.completed ? 1 : 0;
    focusByDay.set(key, entry);
  }

  const keys = [...new Set([...Object.keys(data.days), ...focusByDay.keys()])].sort();
  for (const key of keys) {
    const day = data.days[key];
    if (day) {
      rows.push([key, 'coding_seconds', '', Math.round(day.seconds)]);
      for (const [project, secs] of Object.entries(day.projects)) {
        rows.push([key, 'project_seconds', names.get(project) ?? 'Unknown project', Math.round(secs)]);
      }
      for (const [lang, secs] of Object.entries(day.languages)) {
        rows.push([key, 'language_seconds', lang, Math.round(secs)]);
      }
      rows.push([key, 'files_edited', '', Object.keys(day.files).length]);
    }
    const focus = focusByDay.get(key);
    if (focus) {
      rows.push([key, 'focus_sessions_completed', '', focus.completed]);
      rows.push([key, 'focus_seconds', '', focus.seconds]);
    }
  }
  return rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function buildJson(data: ActivityData, exportedAt: Date): string {
  const names = projectNames(data.projects);
  return JSON.stringify(
    {
      app: 'DevGlow',
      schemaVersion: data.version,
      exportedAt: exportedAt.toISOString(),
      lifetimeSeconds: Math.round(data.lifetimeSeconds),
      projects: Object.fromEntries(Object.entries(data.projects).map(([k, p]) => [k, { ...p, displayName: names.get(k) ?? p.name }])),
      days: data.days,
      focusSessions: data.focusSessions,
      achievements: Object.fromEntries(Object.entries(data.achievements).map(([id, at]) => [id, new Date(at).toISOString()]))
    },
    null,
    2
  );
}
