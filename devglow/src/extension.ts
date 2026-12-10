import * as vscode from 'vscode';
import { readSettings } from './core/config';
import { dayKey } from './core/dates';
import { Logger } from './core/logger';
import { ActivityStore } from './data/activityStore';
import { MilestoneService } from './features/achievements/milestoneService';
import { ActivityTracker } from './features/activity/activityTracker';
import { StatusBarController } from './features/activity/statusBar';
import { exportData } from './features/data/exportCommand';
import { FocusController } from './features/focus/focusController';
import { registerCommands } from './commands';
import { DashboardController } from './views/dashboardController';
import { SidebarProvider } from './views/sidebarProvider';

let store: ActivityStore | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const log = new Logger();
  context.subscriptions.push(log);

  try {
    let settings = readSettings();
    const getSettings = () => settings;

    store = new ActivityStore(context.globalState, log);
    store.load();

    const tracker = new ActivityTracker(store, getSettings, log);
    const milestones = new MilestoneService(store, getSettings);
    const focus = new FocusController(context.globalState, store, getSettings, () => tracker.projectName, () => refreshAll(), log);
    const statusBar = new StatusBarController(store, getSettings);
    const controller = new DashboardController(store, tracker, focus, log);

    const refreshAll = (): void => {
      milestones.evaluate();
      statusBar.update(tracker.status, focus.snapshot());
      void vscode.commands.executeCommand('setContext', 'devglow.paused', tracker.isPaused);
      controller.refresh();
    };

    let ticks = 0;
    context.subscriptions.push(
      tracker, focus, statusBar, controller,
      vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, new SidebarProvider(context.extensionUri, controller)),
      tracker.onDidUpdate(() => {
        // Achievements are cheap but not free: check every ~30 s, refresh the UI every tick.
        if (++ticks % 6 === 0 && milestones.evaluate()) {
          refreshAll();
          return;
        }
        statusBar.update(tracker.status, focus.snapshot());
        controller.refresh();
      }),
      focus.onDidChange(refreshAll),
      focus.onDidTick(snapshot => {
        statusBar.updateTimer(snapshot);
        controller.pushFocus();
      }),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('devglow')) {
          settings = readSettings();
          refreshAll();
        }
      })
    );

    registerCommands({
      context, store, tracker, focus, controller, log, getSettings, refreshAll,
      exportData: format => exportData(format, store!, log)
    });

    focus.start();
    tracker.start();
    refreshAll();
    log.info(`DevGlow activated (${dayKey()})`);
  } catch (err) {
    log.error('Activation failed', err);
    void vscode.window.showErrorMessage('DevGlow failed to start. See the "DevGlow" output channel for details.');
  }
}

export async function deactivate(): Promise<void> {
  await store?.flush();
}
