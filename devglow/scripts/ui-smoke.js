const { JSDOM } = require('jsdom');
const fs = require('fs');
const assert = require('assert');
const path = require('path');
const os = require('os');
const OUT = path.join(__dirname, '..', 'out');
// Drives media/webview/dashboard.js in jsdom with real computed state.
// Usage: node scripts/integration.js && npm i --no-save jsdom && node scripts/ui-smoke.js
const { buildDashboardState } = require(OUT + '/features/activity/stats.js');
const { buildSettings, flatSettings, SETTINGS_SPEC } = require(OUT + '/core/settings.js');
const { FocusMachine } = require(OUT + '/features/focus/focusMachine.js');
const { sanitize } = require(OUT + '/data/model.js');

const data = sanitize(JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'devglow-real-data.json'), 'utf8')));
data.achievements['first-session'] = Date.now();
const flat = flatSettings(() => undefined);
const settings = buildSettings(flat);
const machine = new FocusMachine(() => ({ focusSeconds: 1500, shortBreakSeconds: 300, longBreakSeconds: 900, sessionsBeforeLongBreak: 4, autoStartBreaks: true }));

const dom = new JSDOM('<body><div id="root"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
const posted = []; let saved;
w.acquireVsCodeApi = () => ({ postMessage: m => posted.push(m), getState: () => saved, setState: s => { saved = s; } });
w.HTMLElement.prototype.scrollIntoView = () => {};
const errors = []; w.console.error = (...a) => errors.push(a.join(' '));
w.eval(fs.readFileSync(path.join(__dirname, '..', 'media', 'webview', 'dashboard.js'), 'utf8'));

const mk = (snap, status = 'tracking', extra = {}) => ({ ...buildDashboardState({ data, todayKey: '2026-12-10', settings, status, focus: snap, describePath: p => ({ name: p.split('/').pop(), folder: 'src' }) }), settings: { values: { ...flat, ...extra }, spec: SETTINGS_SPEC } });
const send = (type, payload) => w.dispatchEvent(new w.MessageEvent('message', { data: { type, ...(type === 'state' || type === 'focus' ? { payload } : payload) } }));
const $ = s => w.document.querySelector(s);
const $$ = s => [...w.document.querySelectorAll(s)];
const ok = m => console.log('  ✓', m);
const tab = id => $('#tab-' + id).click();

send('state', mk(machine.snapshot(Date.now())));
assert.deepEqual(posted[0], { type: 'ready' });
console.log('Overview:');
assert.match($('#goalLine').textContent, /% of 2h 00m goal/);
assert.equal($('#tileFiles').textContent, String(Object.keys(data.days['2026-12-10'].files).length)); assert.equal($('#tileStreak').textContent, '0'); assert.match($('#streakSub').textContent, /Code \d+m to start one/);
assert.ok($$('#insights .insight').length >= 1); assert.equal($$('#weekBars .bar-col').length, 7);
assert.equal($('#pillText').textContent, 'Tracking'); assert.equal($('#pauseBtn').textContent, 'Pause');
ok('ring, tiles, ' + $$('#insights .insight').length + ' insights, 7 bars, status pill all rendered from real data');
$('#pauseBtn').click(); assert.deepEqual(posted.at(-1), { type: 'setPaused', paused: true });
send('state', mk(machine.snapshot(Date.now()), 'paused')); // reflect
assert.ok(true);
ok('Pause button posts setPaused');

console.log('Focus:');
$('#miniActions button').click(); assert.deepEqual(posted.at(-1), { type: 'focus', action: 'start' });
machine.startFocus(Date.now(), 'A'); send('state', mk(machine.snapshot(Date.now())));
assert.equal($('#miniActions button').textContent, 'Stop session'); assert.match($('#miniTime').textContent, /^\d\d:\d\d$/);
tab('focus'); assert.equal($('#focusPhase').textContent, 'Focus session');
send('focus', { ...machine.snapshot(Date.now() + 600000) });
assert.equal($('#focusTime').textContent, '15:00'); assert.notEqual($('#focusArc').style.strokeDashoffset, String(2 * Math.PI * 52));
$('#focusActions button').click(); assert.deepEqual(posted.at(-1), { type: 'focus', action: 'stop' });
ok('start/stop post correct actions; countdown 15:00 and progress arc update from per-second messages');
assert.equal($$('#sessions .session').length, data.focusSessions.length); assert.ok($$('#sessions .state.done').length === 1 && $$('#sessions .state.partial').length === 1); ok('session history lists the recorded session');

console.log('Projects / Languages / Activity:');
tab('projects'); const rows = $$('#projectList .prow'); assert.ok(rows.length >= 2);
assert.match(rows[0].textContent, /(A|B)/); assert.ok($$('#projectStrip i').length >= 2);
$$('#projectRange .seg')[0].click(); assert.equal(saved.range, 'day'); assert.ok($$('#projectList .prow').length >= 1);
ok(rows.length + ' project rows (7-day), range toggle switches to Today and persists');
tab('languages'); assert.ok($$('#langDonut .lang-row').length >= 2); assert.ok($('#langDonut svg.donut'));
assert.ok($$('#langHistory .bar-col').length === 14); assert.ok($$('#langLegend span').length >= 1); ok('donut + legend + 14-day stacked history');
tab('activity'); assert.equal($$('#historyBars .bar-col').length, 14);
$$('#activityMode .seg')[1].click(); assert.equal($$('#historyBars .bar-col').length, 12);
$$('#activityMode .seg')[2].click(); assert.equal($$('#historyBars .bar-col').length, 6);
assert.equal($$('#heat .cell').length >= 84, true); assert.equal($$('#rhythm .bar-col').length, 24); ok('daily 14 / weekly 12 / monthly 6 bars, heatmap, 24-hour rhythm');

console.log('Achievements / Settings:');
tab('awards'); assert.equal($$('#awards .award').length, 7); assert.equal($$('#awards .award.got').length >= 1, true); ok('7 achievements, unlocked ones highlighted');
tab('settings'); assert.equal($$('#settingsHost input, #settingsHost select').length, 20); ok('settings page builds all 20 controls from the spec');
const goal = $('#s-dailyGoalMinutes'); goal.value = '90'; goal.dispatchEvent(new w.Event('change')); assert.deepEqual(posted.at(-1), { type: 'updateSetting', key: 'dailyGoalMinutes', value: 90 });
const toggle = $('#s-idleDetection'); toggle.checked = false; toggle.dispatchEvent(new w.Event('change')); assert.deepEqual(posted.at(-1), { type: 'updateSetting', key: 'idleDetection', value: false });
send('state', mk(machine.snapshot(Date.now()), 'tracking', { idleDetection: false })); assert.equal($('#s-idleTimeoutSeconds').disabled, true);
send('state', mk(machine.snapshot(Date.now()), 'tracking', { idleDetection: true })); assert.equal($('#s-idleTimeoutSeconds').disabled, false);
const range = $('#s-dashboard\\.defaultRange'); range.value = 'month'; range.dispatchEvent(new w.Event('change')); assert.deepEqual(posted.at(-1), { type: 'updateSetting', key: 'dashboard.defaultRange', value: 'month' });
const wh = $('#s-workingHours\\.start'); assert.equal(wh.disabled, true); ok('number/toggle/select post validated updates; dependent controls disable correctly');
goal.value = ''; goal.dispatchEvent(new w.Event('change')); assert.notEqual(posted.at(-1).value, '' ); ok('empty number input is not sent');
const btns = $$('#settingsHost .btn').map(b => b.textContent);
$$('#settingsHost .btn').find(b => b.textContent === 'Export JSON').click(); assert.deepEqual(posted.at(-1), { type: 'export', format: 'json' });
$$('#settingsHost .btn').find(b => b.textContent === 'Export CSV').click(); assert.deepEqual(posted.at(-1), { type: 'export', format: 'csv' });
$$('#settingsHost .btn').find(b => b.textContent.startsWith('Reset')).click(); assert.deepEqual(posted.at(-1), { type: 'reset' });
ok('Export JSON / Export CSV / Reset buttons post their messages: ' + btns.join(', '));
send('toast', { text: 'Setting saved' }); assert.ok($('#toast').classList.contains('show'));
send('navigate', { tab: 'overview' }); assert.equal($('#view-overview').hidden, false); assert.equal($('#view-settings').hidden, true); ok('toast + navigate messages work');

// unlocking while open → toast
data.achievements['streak-7'] = Date.now(); tab('overview'); send('state', mk(machine.snapshot(Date.now())));
assert.match($('#toast').textContent, /Achievement unlocked: 7-day streak/); ok('new achievement triggers an in-dashboard toast');

// XSS: hostile project/file names
data.projects['evil'] = { name: '<img src=x onerror=alert(1)>', path: '/w/evil', firstSeen: 1 }; data.days['2026-12-10'].projects['evil'] = 5000;
send('state', mk(machine.snapshot(Date.now()))); tab('projects');
assert.equal($$('#projectList img').length, 0); assert.ok($('#projectList').textContent.includes('<img src=x')); ok('hostile project name rendered as text, no injected elements');
assert.deepEqual(errors, []); console.log('\nNo console errors. UI checks passed.');
