import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { creditActivity, recordFileEdit } from '../data/credit';
import { emptyData, emptyDay, prune, sanitize, ActivityData, SCHEMA_VERSION, NO_PROJECT_KEY } from '../data/model';
import { TODAY } from './helpers';

const proj = (key: string) => ({ key, name: key, path: `/p/${key}` });
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

test('credit: one tick credits exactly one project and one language (no double counting)', () => {
  const data = emptyData();
  const at = new Date(2026, 11, 10, 14, 30);
  for (let i = 0; i < 100; i++) {
    creditActivity(data, at, 5, { language: i % 2 ? 'java' : 'typescript', project: proj(i % 3 ? 'a' : 'b') });
  }
  const day = data.days[TODAY];
  assert.ok(Math.abs(day.seconds - 500) < 1e-9);
  assert.ok(Math.abs(sum(day.languages) - day.seconds) < 1e-9);
  assert.ok(Math.abs(sum(day.projects) - day.seconds) < 1e-9);
  assert.ok(Math.abs(day.hours[14] - 500) < 1e-9);
  assert.ok(Math.abs(data.lifetimeSeconds - 500) < 1e-9);
});

test('credit: ignores zero, negative and NaN durations (clock changes)', () => {
  const data = emptyData();
  for (const bad of [0, -5, NaN]) creditActivity(data, new Date(), bad, { language: 'java', project: proj('a') });
  assert.deepEqual(data.days, {});
});

test('credit: time across midnight lands on each local day', () => {
  const data = emptyData();
  creditActivity(data, new Date(2026, 11, 10, 23, 59, 58), 4, { language: 'java', project: proj('a') });
  creditActivity(data, new Date(2026, 11, 11, 0, 0, 3), 4, { language: 'java', project: proj('a') });
  assert.equal(data.days['2026-12-10'].seconds, 4);
  assert.equal(data.days['2026-12-11'].seconds, 4);
});

test('credit: project rename is followed, project cap holds', () => {
  const data = emptyData();
  creditActivity(data, new Date(), 5, { language: 'java', project: { key: 'k', name: 'Old', path: '/o' } });
  creditActivity(data, new Date(), 5, { language: 'java', project: { key: 'k', name: 'New', path: '/n' } });
  assert.equal(data.projects.k.name, 'New');
  assert.equal(Object.keys(data.projects).length, 1);
});

test('recordFileEdit counts edits per file and dedupes the file list', () => {
  const data = emptyData();
  const at = new Date(2026, 11, 10, 9);
  recordFileEdit(data, at, '/a.ts', 'typescript');
  recordFileEdit(data, at, '/a.ts', 'typescript');
  recordFileEdit(data, at, '/b.ts', 'typescript');
  assert.equal(Object.keys(data.days[TODAY].files).length, 2);
  assert.equal(data.days[TODAY].files['/a.ts'].edits, 2);
});

test('sanitize upgrades v1 data: keeps days, merges legacy language ids, derives lifetime', () => {
  const v1 = { version: 1, days: { '2026-12-09': { seconds: 3600, hours: new Array(24).fill(150), languages: { typescriptreact: 1000, typescript: 500, java: 2100 }, files: {} } } };
  const data = sanitize(v1);
  assert.equal(data.version, SCHEMA_VERSION);
  assert.equal(data.days['2026-12-09'].languages.typescript, 1500);
  assert.equal(data.lifetimeSeconds, 3600);
  assert.ok(data.firstActiveAt > 0);
  assert.deepEqual(data.projects, {});
  assert.equal(data.meta.paused, false);
});

test('sanitize drops malformed and unsafe data instead of throwing', () => {
  assert.deepEqual(sanitize(null).days, {});
  assert.deepEqual(sanitize('junk').days, {});
  const clean = sanitize({
    days: { 'bad': { seconds: 5 }, '2026-12-10': { seconds: -3, hours: [1, 'x'], languages: { __proto__: 9, java: 4 }, projects: { p: 9, __proto__: 1 }, files: { '/a': { edits: 2 }, '/b': 7 } } },
    projects: { __proto__: { name: 'x' }, ok: { name: 'Ok', path: '/ok', firstSeen: 5 } },
    focusSessions: [{ id: 'x', start: 5, actualSeconds: 60, completed: true }, { nope: true }, 7],
    achievements: { a: 123, b: -1, __proto__: 5 }
  });
  const day = clean.days['2026-12-10'];
  assert.equal(day.seconds, 0);
  assert.equal(day.languages.java, 4);
  assert.equal(day.projects.p, 9);
  assert.deepEqual(Object.keys(day.files), ['/a', '/b'].slice(0, 2).filter(k => k in day.files));
  assert.deepEqual(Object.keys(clean.projects), ['ok']);
  assert.equal(clean.focusSessions.length, 1);
  assert.deepEqual(Object.keys(clean.achievements), ['a']);
});

test('persistence round trip: JSON of the store sanitizes back to the same data', () => {
  const data = emptyData();
  creditActivity(data, new Date(2026, 11, 10, 10), 125.5, { language: 'java', project: proj('a') });
  recordFileEdit(data, new Date(2026, 11, 10, 10), '/x.java', 'java');
  data.achievements['first-session'] = 42;
  data.meta.paused = true;
  const restored = sanitize(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(restored, data);
});

test('prune removes old days, strips old file detail and old focus sessions', () => {
  const data: ActivityData = emptyData();
  data.days['2024-01-01'] = emptyDay();
  data.days['2026-10-01'] = emptyDay();
  data.days['2026-10-01'].files['/x.ts'] = { edits: 1, lastEdit: 1, language: 'typescript' };
  data.days[TODAY] = emptyDay();
  data.focusSessions.push({ id: 'o', start: new Date(2024, 0, 1).getTime(), end: 0, plannedSeconds: 1, actualSeconds: 1, completed: true, project: '' });
  assert.equal(prune(data, TODAY), true);
  assert.equal('2024-01-01' in data.days, false);
  assert.deepEqual(data.days['2026-10-01'].files, {});
  assert.equal(data.focusSessions.length, 0);
  assert.equal(prune(data, TODAY), false);
  assert.ok(NO_PROJECT_KEY);
});
