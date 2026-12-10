import * as vscode from 'vscode';
import { dayKey } from '../core/dates';
import { Logger } from '../core/logger';
import { dayFor } from './credit';
import { ActivityData, DayRecord, emptyData, FocusSessionRecord, MAX_FOCUS_SESSIONS, prune, sanitize } from './model';

/** Key kept from v1 so existing data is picked up and upgraded by sanitize(); the payload carries its own schema version. */
const STORAGE_KEY = 'devglow.activity.v1';

/** Owns the in-memory activity data and persists it to globalState. All reads/writes of activity go through here. */
export class ActivityStore {
  private data: ActivityData = emptyData();
  private dirty = false;

  constructor(private readonly memento: vscode.Memento, private readonly log: Logger) {}

  load(): void {
    try {
      this.data = sanitize(this.memento.get<unknown>(STORAGE_KEY));
      if (prune(this.data, dayKey())) {
        this.dirty = true;
      }
    } catch (err) {
      this.log.error('Could not read saved activity; starting fresh', err);
      this.data = emptyData();
    }
  }

  get snapshot(): ActivityData {
    return this.data;
  }

  /** Returns the record for a day, creating it on first write. */
  day(key: string): DayRecord {
    return dayFor(this.data, key);
  }

  addFocusSession(record: FocusSessionRecord): void {
    this.data.focusSessions.push(record);
    if (this.data.focusSessions.length > MAX_FOCUS_SESSIONS) {
      this.data.focusSessions.splice(0, this.data.focusSessions.length - MAX_FOCUS_SESSIONS);
    }
    this.dirty = true;
  }

  markDirty(): void {
    this.dirty = true;
  }

  async flush(): Promise<void> {
    if (!this.dirty) {
      return;
    }
    try {
      this.dirty = false;
      await this.memento.update(STORAGE_KEY, this.data);
    } catch (err) {
      this.dirty = true;
      this.log.error('Could not save activity', err);
    }
  }

  async reset(): Promise<void> {
    this.data = emptyData();
    this.dirty = true;
    await this.flush();
  }
}
