import { dayKey } from '../core/dates';
import { ActivityData, DayRecord, emptyDay, MAX_FILES_PER_DAY, MAX_PROJECTS } from './model';

export interface ProjectRef {
  key: string;
  name: string;
  path: string;
}

export interface CreditContext {
  language: string; // canonical id
  project: ProjectRef;
}

export function dayFor(data: ActivityData, key: string): DayRecord {
  return (data.days[key] ??= emptyDay());
}

/**
 * Credits `seconds` of active time to exactly ONE day, ONE hour bucket, ONE language and ONE project.
 * This is the only place active time is added, which is what guarantees nothing is counted twice:
 * for data written by this function, day.seconds === sum(languages) === sum(projects).
 */
export function creditActivity(data: ActivityData, at: Date, seconds: number, ctx: CreditContext): void {
  if (!(seconds > 0)) {
    return;
  }
  const day = dayFor(data, dayKey(at));
  day.seconds += seconds;
  day.hours[at.getHours()] += seconds;
  day.languages[ctx.language] = (day.languages[ctx.language] ?? 0) + seconds;
  day.projects[ctx.project.key] = (day.projects[ctx.project.key] ?? 0) + seconds;

  const known = data.projects[ctx.project.key];
  if (known) {
    known.name = ctx.project.name; // follows folder renames
    known.path = ctx.project.path;
  } else if (Object.keys(data.projects).length < MAX_PROJECTS) {
    data.projects[ctx.project.key] = { name: ctx.project.name, path: ctx.project.path, firstSeen: at.getTime() };
  }
  data.lifetimeSeconds += seconds;
  if (!data.firstActiveAt) {
    data.firstActiveAt = at.getTime();
  }
}

/** Records one edit to a file for the given day. Returns false if the per-day file cap stopped it. */
export function recordFileEdit(data: ActivityData, at: Date, filePath: string, language: string): boolean {
  const day = dayFor(data, dayKey(at));
  let file = day.files[filePath];
  if (!file) {
    if (Object.keys(day.files).length >= MAX_FILES_PER_DAY) {
      return false;
    }
    file = day.files[filePath] = { edits: 0, lastEdit: 0, language };
  }
  file.edits += 1;
  file.lastEdit = at.getTime();
  file.language = language;
  return true;
}
