import * as vscode from 'vscode';
import { Logger } from '../../core/logger';
import { DevGlowSettings } from '../../core/settings';
import { ActivityStore } from '../../data/activityStore';
import { FocusConfig, FocusEvent, FocusMachine, FocusSnapshot } from './focusMachine';

const RUNTIME_KEY = 'devglow.focus.runtime';

export function focusConfigFrom(settings: DevGlowSettings): FocusConfig {
  return {
    focusSeconds: settings.focus.focusMinutes * 60,
    shortBreakSeconds: settings.focus.shortBreakMinutes * 60,
    longBreakSeconds: settings.focus.longBreakMinutes * 60,
    sessionsBeforeLongBreak: settings.focus.sessionsBeforeLongBreak,
    autoStartBreaks: settings.focus.autoStartBreaks
  };
}

/** Runs the Pomodoro timer: owns the 1 s ticker, persistence, notifications, and session history. */
export class FocusController implements vscode.Disposable {
  private readonly machine: FocusMachine;
  private readonly tickEmitter = new vscode.EventEmitter<FocusSnapshot>();
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  /** Fires every second while a session or break runs. */
  readonly onDidTick = this.tickEmitter.event;
  /** Fires when the phase changes or a session is recorded. */
  readonly onDidChange = this.changeEmitter.event;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly memento: vscode.Memento,
    private readonly store: ActivityStore,
    private readonly getSettings: () => DevGlowSettings,
    private readonly getProjectName: () => string,
    private readonly onSessionRecorded: () => void,
    private readonly log: Logger
  ) {
    this.machine = new FocusMachine(() => focusConfigFrom(this.getSettings()));
  }

  start(): void {
    this.machine.restore(this.memento.get(RUNTIME_KEY), Date.now());
    this.syncTimer();
  }

  snapshot(): FocusSnapshot {
    return this.machine.snapshot(Date.now());
  }

  startFocus(): void {
    this.machine.startFocus(Date.now(), this.getProjectName());
    this.changed();
  }

  stopFocus(): void {
    const record = this.machine.stop(Date.now());
    if (record) {
      this.store.addFocusSession(record);
      this.onSessionRecorded();
    }
    this.changed();
  }

  startBreak(): void {
    if (this.machine.startBreak(Date.now())) {
      this.changed();
    }
  }

  skipBreak(): void {
    this.machine.skipBreak();
    this.changed();
  }

  private changed(): void {
    void this.memento.update(RUNTIME_KEY, this.machine.serialize());
    this.syncTimer();
    this.changeEmitter.fire();
  }

  private syncTimer(): void {
    const running = this.machine.phase !== 'idle';
    if (running && !this.timer) {
      this.timer = setInterval(() => this.tick(), 1000);
    } else if (!running && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private tick(): void {
    try {
      const events = this.machine.tick(Date.now());
      for (const event of events) {
        this.handle(event);
      }
      if (events.length > 0) {
        this.changed();
      }
      this.tickEmitter.fire(this.snapshot());
    } catch (err) {
      this.log.error('Focus tick failed', err);
    }
  }

  private handle(event: FocusEvent): void {
    const notify = this.getSettings().notifications.focus;
    switch (event.type) {
      case 'focus-completed': {
        this.store.addFocusSession(event.record);
        this.onSessionRecorded();
        if (!notify) {
          return;
        }
        const minutes = Math.round(event.record.actualSeconds / 60);
        const breakName = event.breakKind === 'longBreak' ? 'long break' : 'short break';
        if (event.breakStarted) {
          void vscode.window
            .showInformationMessage(`Focus session complete (${minutes}m). Your ${breakName} has started.`, 'Skip break')
            .then(choice => choice === 'Skip break' && this.skipBreak());
        } else {
          void vscode.window
            .showInformationMessage(`Focus session complete (${minutes}m). Time for a ${breakName}.`, 'Start break', 'Skip')
            .then(choice => (choice === 'Start break' ? this.startBreak() : choice === 'Skip' ? this.skipBreak() : undefined));
        }
        break;
      }
      case 'focus-interrupted':
        this.store.addFocusSession(event.record);
        this.onSessionRecorded();
        break;
      case 'break-ended':
        if (notify) {
          void vscode.window
            .showInformationMessage('Break over. Ready for another focus session?', 'Start focus')
            .then(choice => choice === 'Start focus' && this.startFocus());
        }
        break;
    }
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.tickEmitter.dispose();
    this.changeEmitter.dispose();
  }
}
