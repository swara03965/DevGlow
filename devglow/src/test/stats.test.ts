import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { creditActivity } from '../data/credit';
import { emptyData, emptyDay } from '../data/model';
import { evaluateAchievements } from '../features/achievements/achievements';
import { computeStreaks } from '../features/activity/streaks';
import { buildDashboardState, projectNames } from '../features/activity/stats';
import { computeInsights } from '../features/insights/insights';
import { FocusMachine } from '../features/focus/focusMachine';
import { dataWith, defaultSettings, TODAY } from './helpers';

const days = (entries: Record<string, number>) => Object.fromEntries(Object.entries(entries).map(([k, seconds]) => [k, { seconds }]));
const noFocus = () => new FocusMachine(() => ({ focusSeconds: 1500, shortBreakSeconds: 300, longBreakSeconds: 900, sessionsBeforeLongBreak: 4, autoStartBreaks: true })).snapshot(0);
const ref = (key: string, name = key) => ({ key, name, path: `/w/${name}` });
const at = (d: number, h = 10) => new Date(2026, 11, d, h);

test('streak: consecutive days, alive from yesterday, broken, best, empty', () => {
  assert.deepEqual(computeStreaks(days({ '2026-12-08': 900, '2026-12-09': 900, '2026-12-10': 900 }), TODAY, 600), { current: 3, best: 3, todayQualified: true });
  assert.equal(computeStreaks(days({ '2026-12-08': 900, '2026-12-09': 900, '2026-12-10': 60 }), TODAY, 600).current, 2);
  const broken = computeStreaks(days({ '2026-12-01': 900, '2026-12-02': 900, '2026-12-03': 900, '2026-12-04': 900, '2026-12-09': 900 }), TODAY, 600);
  assert.deepEqual([broken.current, broken.best], [1, 4]);
  assert.deepEqual(computeStreaks({}, TODAY, 600), { current: 0, best: 0, todayQualified: false });
});

function sampleData() {
  const data = emptyData();
  // DevGlow: 2h15m today (java + ts), Crewly 1h30m yesterday, StayNest 45m two days ago.
  creditActivity(data, at(10), 4800, { language: 'java', project: ref('dg', 'DevGlow') });
  creditActivity(data, at(10, 11), 3300, { language: 'typescript', project: ref('dg', 'DevGlow') });
  creditActivity(data, at(9), 5400, { language: 'java', project: ref('cr', 'Crewly') });
  creditActivity(data, at(8), 2700, { language: 'python', project: ref('sn', 'StayNest') });
  return data;
}

test('project analytics: time per project, ranking, shares and day/week reports', () => {
  const data = sampleData();
  const s = buildDashboardState({ data, todayKey: TODAY, settings: defaultSettings(), status: 'tracking', focus: noFocus(), describePath: p => ({ name: p, folder: '' }) });
  assert.equal(s.reports.day.projects.length, 1);
  assert.equal(s.reports.day.projects[0].name, 'DevGlow');
  assert.equal(s.reports.day.projects[0].seconds, 8100);
  const week = s.reports.week.projects;
  assert.deepEqual(week.map(p => p.name), ['DevGlow', 'Crewly', 'StayNest']);
  assert.ok(Math.abs(week.reduce((a, p) => a + p.percent, 0) - 100) < 1e-9);
  assert.equal(s.totals.projects, 3);
  assert.equal(s.reports.week.seconds, 8100 + 5400 + 2700);
});

test('project comparison: change vs previous period', () => {
  const data = sampleData();
  // Current window is Dec 4 to Dec 10; the previous window is Nov 27 to Dec 3.
  creditActivity(data, at(2), 3000, { language: 'java', project: ref('dg', 'DevGlow') });
  const s = buildDashboardState({ data, todayKey: TODAY, settings: defaultSettings(), status: 'tracking', focus: noFocus(), describePath: p => ({ name: p, folder: '' }) });
  const dg = s.reports.week.projects.find(p => p.key === 'dg')!;
  assert.equal(dg.previousSeconds, 3000);
  assert.equal(dg.changePercent, Math.round(((8100 - 3000) / 3000) * 100));
});

test('language analytics: totals, percentages and stacked history add up', () => {
  const s = buildDashboardState({ data: sampleData(), todayKey: TODAY, settings: defaultSettings(), status: 'idle', focus: noFocus(), describePath: p => ({ name: p, folder: '' }) });
  const langs = s.reports.week.languages;
  assert.deepEqual(langs.map(l => l.id), ['java', 'typescript', 'python']);
  assert.equal(langs[0].seconds, 4800 + 5400);
  assert.ok(Math.abs(langs.reduce((a, l) => a + l.percent, 0) - 100) < 1e-9);
  const dayParts = s.history.languages.days.find(d => d.key === TODAY)!;
  assert.equal(dayParts.parts.reduce((a, p) => a + p.seconds, 0), dayParts.total);
});

test('duplicate project names are disambiguated by parent folder', () => {
  const names = projectNames({ a: { name: 'app', path: '/w/x/app', firstSeen: 0 }, b: { name: 'app', path: '/w/y/app', firstSeen: 0 } });
  assert.equal(names.get('a'), 'app (x)');
  assert.equal(names.get('b'), 'app (y)');
});

test('history: weekly and monthly buckets sum to the stored days', () => {
  const data = dataWith({ '2026-12-10': 600, '2026-12-03': 300, '2026-11-20': 900 });
  const s = buildDashboardState({ data, todayKey: TODAY, settings: defaultSettings(), status: 'idle', focus: noFocus(), describePath: p => ({ name: p, folder: '' }) });
  assert.equal(s.history.weekly.length, 12);
  assert.equal(s.history.weekly[11].seconds, 600); // Dec 4 to Dec 10
  assert.equal(s.history.weekly[10].seconds, 300); // Nov 27 to Dec 3
  assert.equal(s.history.weekly[9].seconds, 900); // Nov 20 to Nov 26
  assert.equal(s.history.monthly[5].seconds, 900); // December
  assert.equal(s.history.monthly[4].seconds, 900); // November
});

test('insights come only from stored data and stay silent without it', () => {
  const settings = defaultSettings();
  const names = new Map<string, string>();
  assert.deepEqual(computeInsights({ data: emptyData(), todayKey: TODAY, settings, names }), []);
  const data = sampleData();
  const ids = computeInsights({ data, todayKey: TODAY, settings, names: projectNames(data.projects) }).map(i => i.id);
  assert.ok(ids.includes('best-day') && ids.includes('top-language') && ids.includes('top-project'));
});

test('insight: week over week change and weekly goal use real numbers', () => {
  const data = dataWith({ '2026-12-10': 7200, '2026-12-09': 7200, '2026-12-03': 7200, '2026-12-02': 3600 });
  const settings = { ...defaultSettings(), weeklyGoalHours: 4 };
  const out = computeInsights({ data, todayKey: TODAY, settings, names: new Map() });
  const change = out.find(i => i.id === 'week-change')!;
  assert.match(change.title, /up 33%/); // 14400 vs 10800
  assert.equal(out.find(i => i.id === 'weekly-goal')!.title, 'Weekly goal reached');
});

test('achievements: progress, thresholds and permanence of unlocks', () => {
  const data = dataWith({});
  data.lifetimeSeconds = 100 * 3600;
  for (let i = 0; i < 10; i++) data.projects['p' + i] = { name: 'p' + i, path: '', firstSeen: 0 };
  const settings = defaultSettings();
  let a = Object.fromEntries(evaluateAchievements(data, settings, TODAY).map(x => [x.id, x]));
  assert.ok(a['hours-100'].achieved && a['projects-10'].achieved && a['first-session'].achieved);
  assert.equal(a['streak-7'].achieved, false);
  data.achievements['streak-7'] = 1;
  a = Object.fromEntries(evaluateAchievements(data, settings, TODAY).map(x => [x.id, x]));
  assert.ok(a['streak-7'].achieved, 'a stored unlock persists even if old days were pruned');
});

test('achievements: 7- and 30-day streaks from real consecutive days', () => {
  const data = dataWith({});
  for (let i = 0; i < 7; i++) data.days[`2026-12-0${i + 1}`] = { ...emptyDay(), seconds: 900 };
  const a = Object.fromEntries(evaluateAchievements(data, defaultSettings(), TODAY).map(x => [x.id, x]));
  assert.ok(a['streak-7'].achieved);
  assert.equal(a['streak-30'].achieved, false);
  assert.equal(a['streak-30'].current, 7);
});
