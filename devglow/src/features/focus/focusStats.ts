import { addDays, dayKey, lastNDays } from '../../core/dates';
import { FocusSessionRecord } from '../../data/model';

export interface FocusPeriodStats {
  completed: number;
  interrupted: number;
  seconds: number; // focused time, completed and partial sessions
}

export interface FocusRecentRow {
  id: string;
  start: number;
  actualSeconds: number;
  plannedSeconds: number;
  completed: boolean;
  project: string;
}

export function focusStatsFor(sessions: FocusSessionRecord[], keys: string[]): FocusPeriodStats {
  const wanted = new Set(keys);
  const stats: FocusPeriodStats = { completed: 0, interrupted: 0, seconds: 0 };
  for (const s of sessions) {
    if (!wanted.has(dayKey(new Date(s.start)))) {
      continue;
    }
    stats.seconds += s.actualSeconds;
    if (s.completed) {
      stats.completed++;
    } else {
      stats.interrupted++;
    }
  }
  return stats;
}

export function buildFocusSummary(sessions: FocusSessionRecord[], todayKey: string) {
  return {
    today: focusStatsFor(sessions, [todayKey]),
    week: focusStatsFor(sessions, lastNDays(todayKey, 7)),
    previousWeek: focusStatsFor(sessions, lastNDays(addDays(todayKey, -7), 7)),
    completedTotal: sessions.filter(s => s.completed).length,
    recent: sessions
      .slice(-8)
      .reverse()
      .map<FocusRecentRow>(s => ({
        id: s.id, start: s.start, actualSeconds: s.actualSeconds, plannedSeconds: s.plannedSeconds, completed: s.completed, project: s.project
      }))
  };
}
