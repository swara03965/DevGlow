import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { coerceSetting, isSettingKey, SETTINGS_SPEC, settingOrDefault, withinWorkingHours } from '../core/settings';
import { parseIncoming } from '../views/messages';
import { defaultSettings } from './helpers';

test('settings: numbers are clamped and rounded, junk is rejected', () => {
  const spec = SETTINGS_SPEC.dailyGoalMinutes;
  assert.deepEqual(coerceSetting(spec, 99999), { ok: true, value: 1440 });
  assert.deepEqual(coerceSetting(spec, -4), { ok: true, value: 5 });
  assert.deepEqual(coerceSetting(spec, 59.6), { ok: true, value: 60 });
  assert.equal(coerceSetting(spec, '60').ok, false);
  assert.equal(coerceSetting(spec, NaN).ok, false);
  assert.equal(settingOrDefault('dailyGoalMinutes', 'oops'), 120);
});

test('settings: enums, times and booleans are validated; unknown keys are not settings', () => {
  assert.equal(coerceSetting(SETTINGS_SPEC['dashboard.defaultRange'], 'year').ok, false);
  assert.equal(coerceSetting(SETTINGS_SPEC['workingHours.start'], '25:00').ok, false);
  assert.equal(coerceSetting(SETTINGS_SPEC['workingHours.start'], '08:30').ok, true);
  assert.equal(coerceSetting(SETTINGS_SPEC.idleDetection, 'yes').ok, false);
  assert.equal(isSettingKey('__proto__'), false);
  assert.equal(isSettingKey('constructor'), false);
  assert.equal(isSettingKey('dailyGoalMinutes'), true);
});

test('package.json configuration matches the settings spec exactly', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  const props = pkg.contributes.configuration.properties as Record<string, { default: unknown; minimum?: number; maximum?: number }>;
  assert.deepEqual(Object.keys(props).sort(), Object.keys(SETTINGS_SPEC).map(k => `devglow.${k}`).sort());
  for (const [key, spec] of Object.entries(SETTINGS_SPEC)) {
    const p = props[`devglow.${key}`];
    assert.equal(p.default, spec.default, key);
    if (spec.type === 'number') {
      assert.equal(p.minimum, spec.min, key);
      assert.equal(p.maximum, spec.max, key);
    }
  }
});

test('package.json: every contributed command is a registered command id', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'commands.ts'), 'utf8');
  for (const c of pkg.contributes.commands as { command: string }[]) {
    assert.ok(src.includes(`'${c.command}'`), `${c.command} is not registered`);
  }
});

test('working hours: same-day range, midnight-crossing range, disabled', () => {
  const day = { enabled: true, start: '09:00', end: '18:00' };
  assert.equal(withinWorkingHours(day, new Date(2026, 11, 10, 9, 0)), true);
  assert.equal(withinWorkingHours(day, new Date(2026, 11, 10, 17, 59)), true);
  assert.equal(withinWorkingHours(day, new Date(2026, 11, 10, 18, 0)), false);
  assert.equal(withinWorkingHours(day, new Date(2026, 11, 10, 3, 0)), false);
  const night = { enabled: true, start: '22:00', end: '02:00' };
  assert.equal(withinWorkingHours(night, new Date(2026, 11, 10, 23, 30)), true);
  assert.equal(withinWorkingHours(night, new Date(2026, 11, 10, 1, 0)), true);
  assert.equal(withinWorkingHours(night, new Date(2026, 11, 10, 12, 0)), false);
  assert.equal(withinWorkingHours({ ...day, enabled: false }, new Date(2026, 11, 10, 3, 0)), true);
  assert.equal(defaultSettings().workingHours.enabled, false);
});

test('webview messages: only well-formed, known messages are accepted', () => {
  assert.deepEqual(parseIncoming({ type: 'setPaused', paused: true }), { type: 'setPaused', paused: true });
  assert.equal(parseIncoming({ type: 'setPaused', paused: 'yes' }), undefined);
  assert.equal(parseIncoming({ type: 'focus', action: 'format-disk' }), undefined);
  assert.equal(parseIncoming({ type: 'export', format: 'exe' }), undefined);
  assert.equal(parseIncoming({ type: 'openFile', path: 5 }), undefined);
  assert.equal(parseIncoming(null), undefined);
  assert.equal(parseIncoming('x'), undefined);
  assert.equal(parseIncoming({ type: 'rm -rf' }), undefined);
  assert.deepEqual(parseIncoming({ type: 'focus', action: 'start' }), { type: 'focus', action: 'start' });
});
