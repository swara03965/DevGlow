import { FocusSessionRecord } from '../../data/model';

export type FocusPhase = 'idle' | 'focus' | 'shortBreak' | 'longBreak';
export type BreakKind = 'shortBreak' | 'longBreak';

export interface FocusConfig {
  focusSeconds: number;
  shortBreakSeconds: number;
  longBreakSeconds: number;
  sessionsBeforeLongBreak: number;
  autoStartBreaks: boolean;
}

export interface FocusRuntime {
  phase: FocusPhase;
  startedAt: number;
  endsAt: number;
  plannedSeconds: number;
  project: string;
  cycleCompleted: number; // completed focus sessions in the current Pomodoro cycle
  pendingBreak: BreakKind | null; // a break that is due but not started (autoStartBreaks off)
}

export interface FocusSnapshot extends FocusRuntime {
  remainingSeconds: number;
}

export type FocusEvent =
  | { type: 'focus-completed'; record: FocusSessionRecord; breakKind: BreakKind; breakStarted: boolean }
  | { type: 'focus-interrupted'; record: FocusSessionRecord }
  | { type: 'break-ended' };

/** Sessions shorter than this are not recorded (accidental starts). */
export const MIN_RECORDED_SECONDS = 60;
/** If a tick arrives this much later than the previous one, the machine slept; the session can't be called completed. */
const SLEEP_GAP_MS = 120_000;

const idleRuntime = (cycleCompleted = 0): FocusRuntime => ({
  phase: 'idle', startedAt: 0, endsAt: 0, plannedSeconds: 0, project: '', cycleCompleted, pendingBreak: null
});

export class FocusMachine {
  private rt: FocusRuntime = idleRuntime();
  private lastTickAt = Date.now();

  constructor(private readonly getConfig: () => FocusConfig) {}

  get phase(): FocusPhase {
    return this.rt.phase;
  }

  serialize(): FocusRuntime {
    return { ...this.rt };
  }

  /** Restores a persisted runtime. A session whose end time already passed while VS Code was closed is dropped. */
  restore(raw: unknown, now: number): void {
    this.lastTickAt = now;
    const r = raw as Partial<FocusRuntime> | undefined;
    if (!r || typeof r !== 'object') {
      return;
    }
    const cycle = Number.isFinite(r.cycleCompleted) ? Math.max(0, Math.floor(r.cycleCompleted as number)) : 0;
    const phases: FocusPhase[] = ['focus', 'shortBreak', 'longBreak'];
    if (phases.includes(r.phase as FocusPhase) && Number.isFinite(r.endsAt) && (r.endsAt as number) > now && Number.isFinite(r.startedAt)) {
      this.rt = {
        phase: r.phase as FocusPhase,
        startedAt: r.startedAt as number,
        endsAt: r.endsAt as number,
        plannedSeconds: Number.isFinite(r.plannedSeconds) ? (r.plannedSeconds as number) : 0,
        project: typeof r.project === 'string' ? r.project : '',
        cycleCompleted: cycle,
        pendingBreak: null
      };
    } else {
      this.rt = idleRuntime(cycle);
    }
  }

  snapshot(now: number): FocusSnapshot {
    const remaining = this.rt.phase === 'idle' ? 0 : Math.max(0, Math.ceil((this.rt.endsAt - now) / 1000));
    return { ...this.rt, remainingSeconds: remaining };
  }

  startFocus(now: number, project: string): void {
    if (this.rt.phase === 'focus') {
      return;
    }
    const seconds = this.getConfig().focusSeconds;
    this.lastTickAt = now;
    this.rt = {
      phase: 'focus', startedAt: now, endsAt: now + seconds * 1000, plannedSeconds: seconds,
      project, cycleCompleted: this.rt.cycleCompleted, pendingBreak: null
    };
  }

  /** Stops a focus session (recording it as interrupted if long enough) or ends a break. */
  stop(now: number): FocusSessionRecord | null {
    let record: FocusSessionRecord | null = null;
    if (this.rt.phase === 'focus') {
      const actual = Math.min(this.rt.plannedSeconds, Math.max(0, (now - this.rt.startedAt) / 1000));
      if (actual >= MIN_RECORDED_SECONDS) {
        record = this.makeRecord(now, actual, false);
      }
    }
    this.rt = idleRuntime(this.rt.cycleCompleted);
    return record;
  }

  startBreak(now: number): boolean {
    const kind = this.rt.pendingBreak;
    if (!kind) {
      return false;
    }
    this.beginBreak(now, kind);
    return true;
  }

  skipBreak(): void {
    if (this.rt.phase === 'shortBreak' || this.rt.phase === 'longBreak' || this.rt.pendingBreak) {
      this.rt = idleRuntime(this.rt.cycleCompleted);
    }
  }

  tick(now: number): FocusEvent[] {
    const gap = now - this.lastTickAt;
    const previousTick = this.lastTickAt;
    this.lastTickAt = now;
    const events: FocusEvent[] = [];
    if (this.rt.phase === 'idle' || now < this.rt.endsAt) {
      return events;
    }

    if (this.rt.phase === 'focus') {
      if (gap > SLEEP_GAP_MS) {
        // The machine slept through the end of the session: credit only the time we actually saw.
        const seen = Math.min(this.rt.plannedSeconds, Math.max(0, (previousTick - this.rt.startedAt) / 1000));
        const record = seen >= MIN_RECORDED_SECONDS ? this.makeRecord(previousTick, seen, false) : null;
        this.rt = idleRuntime(this.rt.cycleCompleted);
        if (record) {
          events.push({ type: 'focus-interrupted', record });
        }
        return events;
      }
      const record = this.makeRecord(this.rt.endsAt, this.rt.plannedSeconds, true);
      const cycle = this.rt.cycleCompleted + 1;
      const every = Math.max(2, this.getConfig().sessionsBeforeLongBreak);
      const breakKind: BreakKind = cycle % every === 0 ? 'longBreak' : 'shortBreak';
      this.rt = { ...idleRuntime(cycle % every) };
      const breakStarted = this.getConfig().autoStartBreaks;
      if (breakStarted) {
        this.beginBreak(now, breakKind);
      } else {
        this.rt.pendingBreak = breakKind;
      }
      events.push({ type: 'focus-completed', record, breakKind, breakStarted });
      return events;
    }

    // A break ran out.
    this.rt = idleRuntime(this.rt.cycleCompleted);
    events.push({ type: 'break-ended' });
    return events;
  }

  private beginBreak(now: number, kind: BreakKind): void {
    const config = this.getConfig();
    const seconds = kind === 'longBreak' ? config.longBreakSeconds : config.shortBreakSeconds;
    this.rt = {
      phase: kind, startedAt: now, endsAt: now + seconds * 1000, plannedSeconds: seconds,
      project: '', cycleCompleted: this.rt.cycleCompleted, pendingBreak: null
    };
  }

  private makeRecord(end: number, actualSeconds: number, completed: boolean): FocusSessionRecord {
    return {
      id: String(this.rt.startedAt),
      start: this.rt.startedAt,
      end,
      plannedSeconds: this.rt.plannedSeconds,
      actualSeconds: Math.round(actualSeconds),
      completed,
      project: this.rt.project
    };
  }
}
