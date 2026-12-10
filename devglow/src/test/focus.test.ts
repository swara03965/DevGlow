import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { FocusConfig, FocusMachine } from '../features/focus/focusMachine';
import { buildFocusSummary } from '../features/focus/focusStats';

const cfg = (over: Partial<FocusConfig> = {}): FocusConfig => ({ focusSeconds: 1500, shortBreakSeconds: 300, longBreakSeconds: 900, sessionsBeforeLongBreak: 4, autoStartBreaks: true, ...over });
const T0 = new Date(2026, 11, 10, 10).getTime();
const sec = (n: number) => n * 1000;

test('focus: completes after the configured duration and starts a short break', () => {
  const m = new FocusMachine(() => cfg());
  m.startFocus(T0, 'DevGlow');
  assert.equal(m.snapshot(T0).remainingSeconds, 1500);
  assert.deepEqual(m.tick(T0 + sec(1499)), []);
  const events = m.tick(T0 + sec(1500));
  assert.equal(events.length, 1);
  const e = events[0];
  assert.ok(e.type === 'focus-completed' && e.record.completed && e.record.actualSeconds === 1500 && e.record.project === 'DevGlow' && e.breakKind === 'shortBreak');
  assert.equal(m.phase, 'shortBreak');
  assert.equal(m.snapshot(T0 + sec(1500)).remainingSeconds, 300);
  assert.equal(m.tick(T0 + sec(1800))[0].type, 'break-ended');
  assert.equal(m.phase, 'idle');
});

test('focus: every Nth session earns a long break, then the cycle resets', () => {
  const m = new FocusMachine(() => cfg({ sessionsBeforeLongBreak: 2, focusSeconds: 60 }));
  let now = T0;
  const kinds: string[] = [];
  for (let i = 0; i < 4; i++) {
    m.startFocus(now, '');
    now += sec(60);
    const e = m.tick(now)[0];
    if (e.type === 'focus-completed') kinds.push(e.breakKind);
    m.skipBreak();
  }
  assert.deepEqual(kinds, ['shortBreak', 'longBreak', 'shortBreak', 'longBreak']);
});

test('focus: manual break when auto-start is off; skipping clears it', () => {
  const m = new FocusMachine(() => cfg({ autoStartBreaks: false, focusSeconds: 60 }));
  m.startFocus(T0, '');
  m.tick(T0 + sec(60));
  assert.equal(m.phase, 'idle');
  assert.equal(m.snapshot(T0 + sec(60)).pendingBreak, 'shortBreak');
  assert.ok(m.startBreak(T0 + sec(61)));
  assert.equal(m.phase, 'shortBreak');
});

test('focus: stopping early records an interrupted session only if long enough', () => {
  const m = new FocusMachine(() => cfg());
  m.startFocus(T0, '');
  assert.equal(m.stop(T0 + sec(30)), null);
  m.startFocus(T0, '');
  const rec = m.stop(T0 + sec(600));
  assert.ok(rec && !rec.completed && rec.actualSeconds === 600);
  assert.equal(m.phase, 'idle');
});

test('focus: a session that "ended" while the machine slept is not counted as completed', () => {
  const m = new FocusMachine(() => cfg());
  m.startFocus(T0, '');
  m.tick(T0 + sec(300)); // last tick seen at 5 min
  const events = m.tick(T0 + sec(5 * 3600)); // wakes hours later
  assert.equal(events[0].type, 'focus-interrupted');
  if (events[0].type === 'focus-interrupted') {
    assert.equal(events[0].record.completed, false);
    assert.equal(events[0].record.actualSeconds, 300);
  }
});

test('focus: config changes do not alter a running session; restore handles stale and bad data', () => {
  let minutes = 1500;
  const m = new FocusMachine(() => cfg({ focusSeconds: minutes }));
  m.startFocus(T0, '');
  minutes = 60;
  assert.equal(m.snapshot(T0).remainingSeconds, 1500);

  const saved = m.serialize();
  const m2 = new FocusMachine(() => cfg());
  m2.restore(saved, T0 + sec(100));
  assert.equal(m2.phase, 'focus');
  const m3 = new FocusMachine(() => cfg());
  m3.restore(saved, T0 + sec(99999));
  assert.equal(m3.phase, 'idle');
  m3.restore('garbage', T0);
  assert.equal(m3.phase, 'idle');
});

test('focus stats: today / week totals and recent history', () => {
  const rec = (day: number, completed: boolean, actual: number) => ({ id: `${day}${actual}`, start: new Date(2026, 11, day, 9).getTime(), end: 0, plannedSeconds: 1500, actualSeconds: actual, completed, project: '' });
  const s = buildFocusSummary([rec(10, true, 1500), rec(10, false, 300), rec(5, true, 1500), rec(1, true, 1500)], '2026-12-10');
  assert.deepEqual(s.today, { completed: 1, interrupted: 1, seconds: 1800 });
  assert.equal(s.week.completed, 2);
  assert.equal(s.completedTotal, 3);
  assert.equal(s.recent.length, 4);
});
