import * as vscode from 'vscode';
import { Logger } from '../../core/logger';
import { resolveLanguage } from '../../core/languages';
import { DevGlowSettings, withinWorkingHours } from '../../core/settings';
import { creditActivity, ProjectRef, recordFileEdit } from '../../data/credit';
import { ActivityStore } from '../../data/activityStore';
import { NO_PROJECT_KEY } from '../../data/model';
import { TrackingStatus } from './trackingStatus';

const TICK_MS = 5_000;
const SAVE_EVERY_TICKS = 6; // ~30s
/** A gap longer than this means the machine slept or the extension host stalled; we don't credit it. */
const MAX_CREDITABLE_GAP_S = 15;

const NO_PROJECT: ProjectRef = { key: NO_PROJECT_KEY, name: 'No project', path: '' };

/**
 * Measures *active* coding time and attributes each tick to exactly one project and one language.
 * Time counts only while: tracking is not paused, the clock is inside working hours (if enabled),
 * the window is focused, and (if idle detection is on) the user was active within the idle timeout.
 */
export class ActivityTracker implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidUpdate = this.emitter.event;

  private lastActivityAt = 0;
  private lastTickAt = Date.now();
  private ticksSinceSave = 0;
  private currentStatus: TrackingStatus = 'idle';
  private currentProject: ProjectRef = NO_PROJECT;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly store: ActivityStore,
    private readonly getSettings: () => DevGlowSettings,
    private readonly log: Logger
  ) {}

  get status(): TrackingStatus {
    return this.currentStatus;
  }

  get isPaused(): boolean {
    return this.store.snapshot.meta.paused;
  }

  get projectName(): string {
    return this.currentProject.key === NO_PROJECT_KEY ? '' : this.currentProject.name;
  }

  start(): void {
    const touch = (): void => {
      this.lastActivityAt = Date.now();
    };
    const touchIfReading = (): void => {
      if (this.getSettings().countReadingAsActivity) {
        touch();
      }
    };

    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document.uri.scheme === 'file' && e.contentChanges.length > 0) {
          touch();
          this.recordEdit(e.document);
        }
      }),
      vscode.workspace.onDidSaveTextDocument(touch),
      vscode.window.onDidChangeTextEditorSelection(touchIfReading),
      vscode.window.onDidChangeTextEditorVisibleRanges(touchIfReading),
      vscode.window.onDidChangeActiveTextEditor(touchIfReading),
      vscode.window.onDidChangeWindowState(state => {
        // Reset the clock on focus changes so unfocused time is never credited.
        this.lastTickAt = Date.now();
        if (!state.focused) {
          this.currentStatus = 'unfocused';
          this.emitter.fire();
        }
      })
    );

    this.lastTickAt = Date.now();
    this.currentProject = this.resolveProject(vscode.window.activeTextEditor?.document.uri);
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  async setPaused(paused: boolean): Promise<void> {
    this.store.snapshot.meta.paused = paused;
    this.store.markDirty();
    this.lastTickAt = Date.now(); // never credit the moment of resuming
    this.updateStatus(Date.now());
    this.emitter.fire();
    await this.store.flush();
  }

  private computeStatus(now: number): TrackingStatus {
    const settings = this.getSettings();
    if (this.isPaused) {
      return 'paused';
    }
    if (!withinWorkingHours(settings.workingHours, new Date(now))) {
      return 'outside-hours';
    }
    if (!vscode.window.state.focused) {
      return 'unfocused';
    }
    if (settings.idleDetection && now - this.lastActivityAt > settings.idleTimeoutSeconds * 1000) {
      return 'idle';
    }
    return 'tracking';
  }

  private updateStatus(now: number): void {
    this.currentStatus = this.computeStatus(now);
  }

  private tick(): void {
    try {
      const now = Date.now();
      const elapsed = (now - this.lastTickAt) / 1000;
      this.lastTickAt = now;

      this.updateStatus(now);
      const editor = vscode.window.activeTextEditor;
      this.currentProject = this.resolveProject(editor?.document.uri);

      if (this.currentStatus === 'tracking' && elapsed > 0 && elapsed <= MAX_CREDITABLE_GAP_S) {
        creditActivity(this.store.snapshot, new Date(now), elapsed, {
          language: editor ? resolveLanguage(editor.document.languageId, editor.document.uri.fsPath) : 'other',
          project: this.currentProject
        });
        this.store.markDirty();
      }

      if (++this.ticksSinceSave >= SAVE_EVERY_TICKS) {
        this.ticksSinceSave = 0;
        void this.store.flush();
      }
      this.emitter.fire();
    } catch (err) {
      this.log.error('Tracking tick failed', err);
    }
  }

  /** Project = the workspace folder containing the active file; falls back to the first folder, then "No project". */
  private resolveProject(uri: vscode.Uri | undefined): ProjectRef {
    const folder =
      (uri && uri.scheme === 'file' ? vscode.workspace.getWorkspaceFolder(uri) : undefined) ?? vscode.workspace.workspaceFolders?.[0];
    return folder ? { key: folder.uri.toString(), name: folder.name, path: folder.uri.fsPath } : NO_PROJECT;
  }

  private recordEdit(document: vscode.TextDocument): void {
    try {
      const now = Date.now();
      if (this.isPaused || !withinWorkingHours(this.getSettings().workingHours, new Date(now))) {
        return;
      }
      if (recordFileEdit(this.store.snapshot, new Date(now), document.uri.fsPath, resolveLanguage(document.languageId, document.uri.fsPath))) {
        this.store.markDirty();
      }
    } catch (err) {
      this.log.error('Could not record edit', err);
    }
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.disposables.forEach(d => d.dispose());
    this.emitter.dispose();
  }
}
