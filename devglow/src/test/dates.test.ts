import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { addDays, dayKey, lastNDays } from '../core/dates';
import { canonicalLanguage, languageInfo, resolveLanguage } from '../core/languages';
import { formatDuration } from '../core/format';

test('dayKey formats local dates with zero padding', () => {
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('addDays crosses month, year and leap boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.deepEqual(lastNDays('2026-12-10', 3), ['2026-12-08', '2026-12-09', '2026-12-10']);
});

test('day keys follow the local clock at midnight', () => {
  assert.equal(dayKey(new Date(2026, 11, 10, 23, 59, 59)), '2026-12-10');
  assert.equal(dayKey(new Date(2026, 11, 11, 0, 0, 0)), '2026-12-11');
});

test('language resolution uses ids, merges variants and falls back to extensions', () => {
  assert.equal(resolveLanguage('typescriptreact', '/a/b.tsx'), 'typescript');
  assert.equal(resolveLanguage('plaintext', 'C:\\proj\\Main.java'), 'java');
  assert.equal(resolveLanguage('plaintext', '/x/notes'), 'plaintext');
  assert.equal(resolveLanguage(undefined, undefined), 'other');
  assert.equal(canonicalLanguage('JavaScriptReact'), 'javascript');
  assert.equal(languageInfo('java').name, 'Java');
  assert.match(languageInfo('zig').color, /^hsl/);
});

test('formatDuration', () => {
  assert.equal(formatDuration(30), '0m');
  assert.equal(formatDuration(30, true), '30s');
  assert.equal(formatDuration(3900), '1h 05m');
});
