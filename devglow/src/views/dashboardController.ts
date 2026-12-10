import * as path from 'path';
import * as vscode from 'vscode';
import { dayKey } from '../core/dates';
import { readFlatSettings, readSettings, writeSetting } from '../core/config';
import { Logger } from '../core/logger';
import { coerceSetting, isSettingKey, SETTINGS_SPEC } from '../core/settings';
import { ActivityStore } from '../data/activityStore';
import { ActivityTracker } from '../features/activity/activityTracker';
import { buildDashboardState } from '../features/activity/stats';
import { FocusController } from '../features/focus/focusController';
import { parseIncoming } from './messages';

export type TabId = 'overview' | 'projects' | 'languages' | 'activity' | 'focus' | 'awards' | 'settings';

interface Host {
  webview: vscode.Webview;
  isVisible: () => boolean;
}

/** Serves the dashboard to any number of webviews (sidebar view and editor-tab panel) from one place. */
export class DashboardController implements vscode.Disposable {
  private readonly hosts = new Set<Host>();
  private pendingTab: TabId | undefined;

  constructor(
    private readonly store: ActivityStore,
    private readonly tracker: ActivityTracker,
    private readonly focus: FocusController,
    private readonly log: Logger
  ) {}

  attach(webview: vscode.Webview, isVisible: () => boolean): vscode.Disposable {
    const host: Host = { webview, isVisible };
    this.hosts.add(host);
    const sub = webview.onDidReceiveMessage((raw: unknown) => void this.onMessage(raw));
    return new vscode.Disposable(() => {
      sub.dispose();
      this.hosts.delete(host);
    });
  }

  private visibleHosts(): Host[] {
    return [...this.hosts].filter(h => h.isVisible());
  }

  private post(message: unknown): void {
    for (const host of this.visibleHosts()) {
      void host.webview.postMessage(message);
    }
  }

  /** Pushes fresh state. Cheap no-op when nothing is visible. */
  refresh(): void {
    if (this.visibleHosts().length === 0) {
      return;
    }
    try {
      const settings = readSettings();
      const state = buildDashboardState({
        data: this.store.snapshot,
        todayKey: dayKey(),
        settings,
        status: this.tracker.status,
        focus: this.focus.snapshot(),
        describePath: describeFile
      });
      this.post({ type: 'state', payload: { ...state, settings: { values: readFlatSettings(), spec: SETTINGS_SPEC } } });
    } catch (err) {
      this.log.error('Could not build dashboard state', err);
    }
  }

  /** Lightweight per-second update for the focus timer. */
  pushFocus(): void {
    if (this.visibleHosts().length > 0) {
      this.post({ type: 'focus', payload: this.focus.snapshot() });
    }
  }

  navigate(tab: TabId): void {
    this.pendingTab = tab;
    this.post({ type: 'navigate', tab });
  }

  private toast(text: string): void {
    this.post({ type: 'toast', text });
  }

  private async onMessage(raw: unknown): Promise<void> {
    const msg = parseIncoming(raw);
    if (!msg) {
      return;
    }
    try {
      switch (msg.type) {
        case 'ready':
          this.refresh();
          if (this.pendingTab) {
            this.post({ type: 'navigate', tab: this.pendingTab });
            this.pendingTab = undefined;
          }
          break;
        case 'openFile':
          await this.openFile(msg.path);
          break;
        case 'setPaused':
          await this.tracker.setPaused(msg.paused);
          break;
        case 'focus':
          await vscode.commands.executeCommand(
            { start: 'devglow.startFocus', stop: 'devglow.stopFocus', startBreak: 'devglow.startBreak', skipBreak: 'devglow.skipBreak' }[msg.action]
          );
          break;
        case 'updateSetting':
          await this.updateSetting(msg.key, msg.value);
          break;
        case 'export':
          await vscode.commands.executeCommand(msg.format === 'json' ? 'devglow.exportJson' : 'devglow.exportCsv');
          break;
        case 'reset':
          await vscode.commands.executeCommand('devglow.resetData');
          break;
      }
    } catch (err) {
      this.log.error(`Webview message "${msg.type}" failed`, err);
    }
  }

  private async updateSetting(key: string, value: unknown): Promise<void> {
    if (!isSettingKey(key)) {
      return;
    }
    const result = coerceSetting(SETTINGS_SPEC[key], value);
    if (!result.ok) {
      this.refresh(); // snap the control back to the stored value
      return;
    }
    await writeSetting(key, result.value);
    this.toast('Setting saved');
  }

  /** Only opens files DevGlow itself recorded, so a compromised webview can't open arbitrary paths. */
  private async openFile(filePath: string): Promise<void> {
    const known = Object.values(this.store.snapshot.days).some(d => Object.hasOwn(d.files, filePath));
    if (!known) {
      return;
    }
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(filePath), { preview: true });
    } catch {
      void vscode.window.showWarningMessage(`DevGlow couldn't open ${path.basename(filePath)}. It may have been moved or deleted.`);
    }
  }

  dispose(): void {
    this.hosts.clear();
  }
}

function describeFile(absolutePath: string): { name: string; folder: string } {
  const name = path.basename(absolutePath);
  const relative = vscode.workspace.asRelativePath(vscode.Uri.file(absolutePath), false);
  const folder = relative === absolutePath ? path.basename(path.dirname(absolutePath)) : path.posix.dirname(relative);
  return { name, folder: folder === '.' ? '' : folder };
}
