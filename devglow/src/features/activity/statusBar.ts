import * as vscode from 'vscode';
import { dayKey } from '../../core/dates';
import { formatDuration } from '../../core/format';
import { DevGlowSettings } from '../../core/settings';
import { ActivityStore } from '../../data/activityStore';
import { FocusSnapshot } from '../focus/focusMachine';
import { computeStreaks } from './streaks';
import { STATUS_LABELS, TrackingStatus } from './trackingStatus';

const clock = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

/** Two status bar items: today's coding time (with pause state) and the focus countdown. Both open the control menu. */
export class StatusBarController implements vscode.Disposable {
  private readonly main = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  private readonly timer = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);

  constructor(private readonly store: ActivityStore, private readonly getSettings: () => DevGlowSettings) {
    this.main.command = 'devglow.showMenu';
    this.main.name = 'DevGlow';
    this.timer.command = 'devglow.showMenu';
    this.timer.name = 'DevGlow focus timer';
  }

  update(status: TrackingStatus, focus: FocusSnapshot): void {
    this.updateMain(status);
    this.updateTimer(focus);
  }

  /** Cheap per-second refresh for the focus countdown only. */
  updateTimer(focus: FocusSnapshot): void {
    if (focus.phase === 'focus') {
      this.timer.text = `$(target) ${clock(focus.remainingSeconds)}`;
      this.timer.tooltip = 'Focus session in progress. Click for controls.';
      this.timer.show();
    } else if (focus.phase === 'shortBreak' || focus.phase === 'longBreak') {
      this.timer.text = `$(coffee) ${clock(focus.remainingSeconds)}`;
      this.timer.tooltip = 'Break in progress. Click for controls.';
      this.timer.show();
    } else if (focus.pendingBreak) {
      this.timer.text = '$(coffee) Break due';
      this.timer.tooltip = 'Your focus session is complete. Click to start your break.';
      this.timer.show();
    } else {
      this.timer.hide();
    }
  }

  private updateMain(status: TrackingStatus): void {
    const settings = this.getSettings();
    if (!settings.showStatusBar) {
      this.main.hide();
      return;
    }
    const today = dayKey();
    const seconds = this.store.snapshot.days[today]?.seconds ?? 0;
    const streak = computeStreaks(this.store.snapshot.days, today, settings.streakMinMinutes * 60);
    const time = formatDuration(seconds);

    this.main.text = status === 'paused' ? `$(debug-pause) Paused, ${time}` : `$(pulse) ${time}`;
    this.main.backgroundColor = status === 'paused' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    this.main.tooltip = new vscode.MarkdownString(
      `**DevGlow**  \nToday: ${time}  \nStatus: ${STATUS_LABELS[status]}  \n` +
        `Streak: ${streak.current} day${streak.current === 1 ? '' : 's'}  \nClick for tracking and focus controls`
    );
    this.main.show();
  }

  dispose(): void {
    this.main.dispose();
    this.timer.dispose();
  }
}
