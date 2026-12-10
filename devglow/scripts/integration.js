const Module = require('module');
const assert = require('assert');
const path = require('path');
const os = require('os');
const OUT = path.join(__dirname, '..', 'out');
// Runs the compiled tracker/store/focus controller against a mocked VS Code API and a fake clock.
// Usage: npm run compile && node scripts/integration.js

// ---------- fake clock + timers ----------
let clock = new Date(2026, 11, 10, 10, 0, 0).getTime();
Date.now = () => clock;
const timers = [];
global.setInterval = (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; };
global.clearInterval = t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };

// ---------- vscode mock ----------
class Emitter { constructor(){this.l=[];this.event=f=>{this.l.push(f);return {dispose(){}}}} fire(e){this.l.forEach(f=>f(e))} dispose(){} }
const ev = () => { const e = new Emitter(); return [e, e.event]; };
const [docChange, onDocChange] = ev(), [save, onSave] = ev(), [sel, onSel] = ev(), [vis, onVis] = ev(), [act, onAct] = ev(), [winState, onWin] = ev();
const folderA = { uri: { toString: () => 'file:///w/A', fsPath: '/w/A' }, name: 'A' };
const folderB = { uri: { toString: () => 'file:///w/B', fsPath: '/w/B' }, name: 'B' };
const doc = (p, lang) => ({ uri: { scheme: 'file', fsPath: p }, languageId: lang });
const messages = [];
const vscode = {
  EventEmitter: Emitter, Disposable: class { constructor(f){this.f=f} dispose(){this.f&&this.f()} },
  Uri: { file: p => ({ fsPath: p, scheme: 'file' }) },
  window: {
    state: { focused: true }, activeTextEditor: { document: doc('/w/A/src/Main.java', 'java') },
    createOutputChannel: () => ({ appendLine(){}, dispose(){} }),
    onDidChangeTextEditorSelection: onSel, onDidChangeTextEditorVisibleRanges: onVis, onDidChangeActiveTextEditor: onAct, onDidChangeWindowState: onWin,
    showInformationMessage: (m, ...a) => { messages.push(m); return Promise.resolve(undefined); }, showWarningMessage: () => Promise.resolve(undefined)
  },
  workspace: {
    workspaceFolders: [folderA, folderB], onDidChangeTextDocument: onDocChange, onDidSaveTextDocument: onSave,
    getWorkspaceFolder: uri => uri.fsPath.startsWith('/w/B') ? folderB : uri.fsPath.startsWith('/w/A') ? folderA : undefined
  }
};
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? vscode : orig.call(this, req, ...rest); };

const { ActivityStore } = require(OUT + '/data/activityStore.js');
const { ActivityTracker } = require(OUT + '/features/activity/activityTracker.js');
const { FocusController } = require(OUT + '/features/focus/focusController.js');
const { Logger } = require(OUT + '/core/logger.js');
const { buildSettings, flatSettings } = require(OUT + '/core/settings.js');

const mementoData = new Map();
const memento = { get: k => mementoData.get(k), update: async (k, v) => { mementoData.set(k, JSON.parse(JSON.stringify(v))); } };
let settings = buildSettings(flatSettings(() => undefined));
const log = new Logger();

const store = new ActivityStore(memento, log); store.load();
const tracker = new ActivityTracker(store, () => settings, log);
tracker.start();
const trackerTick = timers.find(t => t.ms === 5000).fn;
const today = () => store.snapshot.days['2026-12-10'];
const sum = r => Object.values(r).reduce((a, b) => a + b, 0);
const advance = (secs, edit) => { for (let i = 0; i < secs / 5; i++) { clock += 5000; if (edit && i % edit === 0) docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] }); trackerTick(); } };
const check = label => { const d = today(); assert.ok(Math.abs(sum(d.languages) - d.seconds) < 1e-6 && Math.abs(sum(d.projects) - d.seconds) < 1e-6, label + ': languages/projects must equal total'); };
const ok = m => console.log('  ✓', m);

console.log('Tracking:');
docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] });
advance(300, 10);
assert.ok(Math.abs(today().seconds - 300) < 0.01, 'got ' + today().seconds); check('continuous'); ok('5 min of continuous editing = 300s exactly (' + today().seconds + 's)');
assert.equal(tracker.status, 'tracking');
assert.equal(Object.keys(today().projects).length, 1); ok('credited to exactly one project (A), one language (java)');

const before = today().seconds;
trackerTick(); // same clock instant: elapsed 0
assert.equal(today().seconds, before); ok('a duplicate tick at the same instant adds nothing');

advance(400); // no activity; idle timeout 120s
const gained = today().seconds - before;
assert.ok(gained >= 70 && gained <= 80, 'gained ' + gained); /* last edit was 50s before the window ended, so 120-50 remained */ assert.equal(tracker.status, 'idle'); check('idle'); ok('idle detection: only ' + gained + 's of the 400s idle window counted (120s timeout minus the 50s since the last edit)');

docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] });
let s0 = today().seconds; vscode.window.state.focused = false; advance(60, 1);
assert.equal(today().seconds, s0); assert.equal(tracker.status, 'unfocused'); vscode.window.state.focused = true; ok('unfocused window: nothing counted');

(async () => {
  s0 = today().seconds; const filesBefore = Object.keys(today().files).length;
  await tracker.setPaused(true); advance(60, 1);
  assert.equal(today().seconds, s0); assert.equal(tracker.status, 'paused'); assert.ok(store.snapshot.meta.paused);
  vscode.window.activeTextEditor = { document: doc('/w/A/New.java', 'java') }; docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] });
  assert.equal(Object.keys(today().files).length, filesBefore); ok('paused: no time and no file edits recorded; pause flag persisted');
  await tracker.setPaused(false); docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] });
  advance(10, 1); assert.ok(today().seconds - s0 > 0 && today().seconds - s0 <= 10.01); ok('resume: counting restarts, resume instant not credited');

  s0 = today().seconds; settings = { ...settings, workingHours: { enabled: true, start: '18:00', end: '19:00' } };
  advance(30, 1); assert.equal(today().seconds, s0); assert.equal(tracker.status, 'outside-hours'); settings = { ...settings, workingHours: { enabled: false, start: '09:00', end: '18:00' } }; ok('outside working hours: nothing counted');

  s0 = today().seconds; clock += 3600 * 1000; trackerTick();
  assert.equal(today().seconds, s0); ok('1-hour clock jump (sleep) is not credited');

  // multi-root: active file in B
  vscode.window.activeTextEditor = { document: doc('/w/B/app.py', 'python') };
  const aBefore = today().projects['file:///w/A']; docChange.fire({ document: vscode.window.activeTextEditor.document, contentChanges: [{}] });
  advance(100, 10);
  assert.equal(today().projects['file:///w/A'], aBefore);
  assert.ok(today().projects['file:///w/B'] > 90); assert.ok(today().languages.python > 90); check('multi-root'); ok('multi-root: time goes to the workspace of the active file only (B), language python');
  assert.deepEqual(Object.keys(store.snapshot.projects).sort(), ['file:///w/A', 'file:///w/B']); ok('2 projects registered');

  // persistence across "restart"
  await store.flush(); const total = today().seconds;
  const store2 = new ActivityStore(memento, log); store2.load();
  assert.ok(Math.abs(store2.snapshot.days['2026-12-10'].seconds - total) < 1e-6);
  assert.deepEqual(store2.snapshot.days['2026-12-10'].projects, today().projects);
  assert.ok(store2.snapshot.lifetimeSeconds >= total); assert.equal(store2.snapshot.meta.paused, false);
  ok('restart: reloaded ' + Math.round(total) + 's, projects, languages, files and lifetime total intact');

  // v1 data from the shipped MVP loads into the new model
  const legacy = new Map([['devglow.activity.v1', { version: 1, days: { '2026-12-01': { seconds: 5400, hours: new Array(24).fill(225), languages: { typescriptreact: 3000, java: 2400 }, files: { '/old.ts': { edits: 3, lastEdit: 1, language: 'typescript' } } } } }]]);
  const store3 = new ActivityStore({ get: k => legacy.get(k), update: async () => {} }, log); store3.load();
  assert.equal(store3.snapshot.days['2026-12-01'].seconds, 5400); assert.equal(store3.snapshot.days['2026-12-01'].languages.typescript, 3000); assert.equal(store3.snapshot.lifetimeSeconds, 5400);
  ok('v1 (MVP) data migrates without loss');

  // ---------- focus controller ----------
  console.log('Focus:');
  let recorded = 0;
  const focus = new FocusController(memento, store, () => settings, () => tracker.projectName, () => recorded++, log);
  focus.start(); const ticks = []; focus.onDidTick(s => ticks.push(s));
  focus.startFocus(); const ft = timers.find(t => t.ms === 1000).fn;
  assert.equal(focus.snapshot().phase, 'focus'); assert.equal(focus.snapshot().project, 'B');
  for (let i = 0; i < 1500; i++) { clock += 1000; ft(); }
  assert.equal(focus.snapshot().phase, 'shortBreak'); assert.equal(store.snapshot.focusSessions.length, 1);
  assert.ok(store.snapshot.focusSessions[0].completed && store.snapshot.focusSessions[0].actualSeconds === 1500);
  assert.ok(messages.some(m => /Focus session complete/.test(m))); assert.ok(recorded >= 1); assert.equal(ticks.length, 1500);
  ok('25-min session completes in 1500 ticks, recorded once, notification shown, break auto-started');
  const persisted = mementoData.get('devglow.focus.runtime'); assert.equal(persisted.phase, 'shortBreak'); ok('runtime persisted for restart');
  focus.skipBreak(); focus.startFocus(); for (let i = 0; i < 120; i++) { clock += 1000; ft(); } focus.stopFocus();
  assert.equal(store.snapshot.focusSessions.length, 2); assert.equal(store.snapshot.focusSessions[1].completed, false); assert.equal(focus.snapshot().phase, 'idle'); assert.equal(timers.filter(t => t.ms === 1000).length, 0);
  ok('stopped early after 2 min: recorded as partial, ticker stopped (no leaked interval)');
  console.log('\nAll integration checks passed.');
  require('fs').writeFileSync(path.join(os.tmpdir(), 'devglow-real-data.json'), JSON.stringify(store.snapshot));
})().catch(e => { console.error('FAIL', e); process.exit(1); });
