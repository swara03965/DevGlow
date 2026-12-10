import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { creditActivity, recordFileEdit } from '../data/credit';
import { emptyData, sanitize } from '../data/model';
import { buildCsv, buildJson, csvCell } from '../features/data/exporter';

test('csv cells are quoted per RFC 4180 and defuse spreadsheet formulas', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell(42), '42');
});

function sample() {
  const data = emptyData();
  const at = new Date(2026, 11, 10, 10);
  creditActivity(data, at, 600, { language: 'java', project: { key: 'k', name: 'Dev,Glow', path: '/w/Dev,Glow' } });
  recordFileEdit(data, at, '/w/a.java', 'java');
  data.focusSessions.push({ id: '1', start: at.getTime(), end: at.getTime(), plannedSeconds: 1500, actualSeconds: 1500, completed: true, project: '' });
  return data;
}

test('csv export: long format with every metric and a header', () => {
  const lines = buildCsv(sample()).trim().split('\n');
  assert.equal(lines[0], 'date,metric,name,value');
  assert.ok(lines.includes('2026-12-10,coding_seconds,,600'));
  assert.ok(lines.includes('2026-12-10,project_seconds,"Dev,Glow",600'));
  assert.ok(lines.includes('2026-12-10,language_seconds,java,600'));
  assert.ok(lines.includes('2026-12-10,files_edited,,1'));
  assert.ok(lines.includes('2026-12-10,focus_sessions_completed,,1'));
  assert.ok(lines.includes('2026-12-10,focus_seconds,,1500'));
});

test('json export is valid, versioned, and carries the data', () => {
  const parsed = JSON.parse(buildJson(sample(), new Date(2026, 11, 10)));
  assert.equal(parsed.app, 'DevGlow');
  assert.equal(parsed.days['2026-12-10'].seconds, 600);
  assert.equal(parsed.focusSessions.length, 1);
  assert.equal(parsed.projects.k.displayName, 'Dev,Glow');
  assert.equal(sanitize(parsed).days['2026-12-10'].seconds, 600); // re-importable shape
});
