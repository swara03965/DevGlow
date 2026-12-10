import * as vscode from 'vscode';
import { dayKey } from '../../core/dates';
import { DevGlowSettings } from '../../core/settings';
import { ActivityStore } from '../../data/activityStore';
import { DEFINITIONS, evaluateAchievements } from './achievements';

/** Detects newly earned achievements and the daily-goal milestone, persists them, and notifies once. */
export class MilestoneService {
  constructor(private readonly store: ActivityStore, private readonly getSettings: () => DevGlowSettings) {}

  /** Returns true when something changed that the UI should show. */
  evaluate(): boolean {
    const data = this.store.snapshot;
    const settings = this.getSettings();
    const today = dayKey();
    const seeded = data.meta.achievementsSeeded;
    let changed = false;

    const newly = evaluateAchievements(data, settings, today).filter(a => a.achieved && !data.achievements[a.id]);
    if (newly.length > 0) {
      const now = Date.now();
      newly.forEach(a => (data.achievements[a.id] = now));
      changed = true;
      // The very first evaluation after installing/upgrading seeds earlier progress silently.
      if (seeded && settings.notifications.achievements) {
        const names = newly.map(a => a.title).join(', ');
        void vscode.window
          .showInformationMessage(`Achievement unlocked: ${names}`, 'Open dashboard')
          .then(choice => choice && vscode.commands.executeCommand('devglow.openDashboard'));
      }
    }

    const todaySeconds = data.days[today]?.seconds ?? 0;
    const goalSeconds = settings.dailyGoalMinutes * 60;
    if (todaySeconds >= goalSeconds && data.meta.goalNotifiedDay !== today) {
      data.meta.goalNotifiedDay = today;
      changed = true;
      if (seeded && settings.notifications.goal) {
        void vscode.window.showInformationMessage(`Daily goal reached: ${settings.dailyGoalMinutes} minutes of coding today.`);
      }
    }

    if (!seeded) {
      data.meta.achievementsSeeded = true;
      changed = true;
    }
    if (changed) {
      this.store.markDirty();
    }
    return changed;
  }
}

export const ACHIEVEMENT_COUNT = DEFINITIONS.length;
