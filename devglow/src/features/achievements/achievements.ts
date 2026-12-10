import { DevGlowSettings } from '../../core/settings';
import { ActivityData, NO_PROJECT_KEY } from '../../data/model';
import { computeStreaks } from '../activity/streaks';

export interface AchievementStatus {
  id: string;
  title: string;
  description: string;
  unit: string;
  current: number;
  target: number;
  achieved: boolean;
  unlockedAt: number | null;
}

interface Definition {
  id: string;
  title: string;
  description: string;
  unit: string;
  target: number;
  metric: (data: ActivityData, settings: DevGlowSettings, todayKey: string) => number;
}

export const DEFINITIONS: Definition[] = [
  { id: 'first-session', title: 'First coding session', description: 'Code for 5 minutes with DevGlow tracking.', unit: 'min', target: 5, metric: d => Math.floor(d.lifetimeSeconds / 60) },
  { id: 'streak-7', title: '7-day streak', description: 'Code on 7 days in a row.', unit: 'days', target: 7, metric: (d, s, t) => computeStreaks(d.days, t, s.streakMinMinutes * 60).best },
  { id: 'streak-30', title: '30-day streak', description: 'Code on 30 days in a row.', unit: 'days', target: 30, metric: (d, s, t) => computeStreaks(d.days, t, s.streakMinMinutes * 60).best },
  { id: 'hours-100', title: '100 hours coded', description: 'Reach 100 hours of active coding time.', unit: 'h', target: 100, metric: d => Math.floor(d.lifetimeSeconds / 3600) },
  { id: 'projects-10', title: '10 projects tracked', description: 'Code in 10 different workspaces.', unit: 'projects', target: 10, metric: d => Object.keys(d.projects).filter(k => k !== NO_PROJECT_KEY).length },
  { id: 'first-focus', title: 'First focus session', description: 'Complete a full focus session.', unit: 'sessions', target: 1, metric: d => d.focusSessions.filter(s => s.completed).length },
  {
    id: 'goal-hit', title: 'Goal getter', description: 'Reach your daily coding goal.', unit: 'days', target: 1,
    metric: (d, s) => Object.values(d.days).filter(day => day.seconds >= s.dailyGoalMinutes * 60).length
  }
];

/** Progress for every achievement. An unlock is permanent: once stored, it stays achieved even if old data is pruned. */
export function evaluateAchievements(data: ActivityData, settings: DevGlowSettings, todayKey: string): AchievementStatus[] {
  return DEFINITIONS.map(def => {
    const current = def.metric(data, settings, todayKey);
    const unlockedAt = data.achievements[def.id] ?? null;
    return {
      id: def.id, title: def.title, description: def.description, unit: def.unit, target: def.target,
      current: Math.min(current, def.target),
      achieved: unlockedAt !== null || current >= def.target,
      unlockedAt
    };
  });
}
