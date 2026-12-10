import * as vscode from 'vscode';
import { Logger } from './core/logger';
import { DevGlowSettings } from './core/settings';
import { ActivityStore } from './data/activityStore';
import { ActivityTracker } from './features/activity/activityTracker';
import { FocusController } from './features/focus/focusController';
import { DashboardController } from './views/dashboardController';
import { openDashboardPanel } from './views/dashboardPanel';

export interface CommandDeps {
  context: vscode.ExtensionContext;
  store: ActivityStore;
  tracker: ActivityTracker;
  focus: FocusController;
  controller: DashboardController;
  log: Logger;
  getSettings: () => DevGlowSettings;
  refreshAll: () => void;
  exportData: (format: 'json' | 'csv') => Promise<void>;
}

/** Registers every command in one place so the control surface is easy to audit. */
export function registerCommands(deps: CommandDeps): void {
  const { context, store, tracker, focus, controller, getSettings, refreshAll } = deps;
  const add = (id: string, handler: () => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  };

  add('devglow.openDashboard', () => vscode.commands.executeCommand('workbench.view.extension.devglow'));
  add('devglow.openDashboardPanel', () => openDashboardPanel(context.extensionUri, controller));
  add('devglow.openSettings', async () => {
    controller.navigate('settings');
    await vscode.commands.executeCommand('workbench.view.extension.devglow');
  });

  add('devglow.pauseTracking', () => tracker.setPaused(true));
  add('devglow.resumeTracking', () => tracker.setPaused(false));
  add('devglow.toggleTracking', () => tracker.setPaused(!tracker.isPaused));

  add('devglow.startFocus', () => focus.startFocus());
  add('devglow.stopFocus', () => focus.stopFocus());
  add('devglow.startBreak', () => focus.startBreak());
  add('devglow.skipBreak', () => focus.skipBreak());

  add('devglow.exportJson', () => deps.exportData('json'));
  add('devglow.exportCsv', () => deps.exportData('csv'));

  add('devglow.resetData', async () => {
    const confirm = await vscode.window.showWarningMessage(
      'Reset all DevGlow data? This clears coding time, projects, streaks, focus history and achievements. Your settings are kept.',
      { modal: true },
      'Reset'
    );
    if (confirm === 'Reset') {
      await store.reset();
      refreshAll();
    }
  });

  add('devglow.showMenu', async () => {
    const snap = focus.snapshot();
    const settings = getSettings();
    type Item = vscode.QuickPickItem & { command?: string };
    const items: Item[] = [
      { label: '$(dashboard) Open dashboard', command: 'devglow.openDashboard' },
      { label: '$(window) Open dashboard in editor', command: 'devglow.openDashboardPanel' },
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      tracker.isPaused
        ? { label: '$(debug-continue) Resume tracking', command: 'devglow.resumeTracking' }
        : { label: '$(debug-pause) Pause tracking', command: 'devglow.pauseTracking' }
    ];
    if (snap.phase === 'focus') {
      items.push({ label: '$(debug-stop) Stop focus session', command: 'devglow.stopFocus' });
    } else if (snap.phase === 'shortBreak' || snap.phase === 'longBreak') {
      items.push({ label: '$(debug-step-over) End break', command: 'devglow.skipBreak' });
      items.push({ label: `$(play) Start ${settings.focus.focusMinutes}-minute focus session`, command: 'devglow.startFocus' });
    } else {
      if (snap.pendingBreak) {
        items.push({ label: '$(coffee) Start break', command: 'devglow.startBreak' });
      }
      items.push({ label: `$(play) Start ${settings.focus.focusMinutes}-minute focus session`, command: 'devglow.startFocus' });
    }
    items.push(
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: '$(gear) Settings', command: 'devglow.openSettings' }
    );
    const pick = await vscode.window.showQuickPick(items, { title: 'DevGlow', placeHolder: 'Tracking and focus controls' });
    if (pick?.command) {
      await vscode.commands.executeCommand(pick.command);
    }
  });
}
