/* DevGlow dashboard. Static markup is trusted; all user data (file/project names) is inserted with textContent. */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  const ui = { tab: saved.tab || 'overview', range: saved.range || null, activityMode: saved.activityMode || 'daily', seen: Array.isArray(saved.seen) ? saved.seen : null };
  const persist = () => vscode.setState({ tab: ui.tab, range: ui.range, activityMode: ui.activityMode, seen: ui.seen });
  const post = message => vscode.postMessage(message);

  let state = null;
  const RING = 2 * Math.PI * 52;
  const PALETTE = ['#2bd9ff', '#8f6bff', '#46e3a0', '#ffb547', '#ff7a8a', '#6fa8ff', '#e08bff', '#9be15d'];
  const TABS = [
    ['overview', 'Overview'], ['projects', 'Projects'], ['languages', 'Languages'], ['activity', 'Activity'],
    ['focus', 'Focus'], ['awards', 'Achievements'], ['settings', 'Settings']
  ];
  const RANGES = [['day', 'Today'], ['week', '7 days'], ['month', '30 days']];
  const PREVIOUS = { day: 'yesterday', week: 'the previous 7 days', month: 'the previous 30 days' };
  const STATUS = { tracking: 'Tracking', idle: 'Idle', paused: 'Paused', 'outside-hours': 'Outside hours', unfocused: 'Not focused' };

  /* ---------- helpers ---------- */

  function make(ns, tag, props, children) {
    const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key === 'class') el.setAttribute('class', value);
      else if (key === 'text') el.textContent = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (value !== undefined && value !== null && value !== false) el.setAttribute(key, String(value));
    }
    for (const child of children.flat()) {
      if (child !== null && child !== undefined && child !== false) el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }
  const h = (tag, props, ...children) => make(null, tag, props, children);
  const sv = (tag, props, ...children) => make('http://www.w3.org/2000/svg', tag, props, children);
  const $ = id => document.getElementById(id);

  function duration(totalSeconds, withSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    if (s < 60) return withSeconds || s === 0 ? s + 's' : '<1m';
    const m = Math.floor(s / 60);
    return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
  }
  const clock = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  function ago(ts) {
    const m = Math.floor((Date.now() - ts) / 60000);
    return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : Math.floor(m / 1440) + 'd ago';
  }
  function languageColor(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 360;
    return 'hsl(' + hash + ', 70%, 64%)';
  }

  /** Rebuilds a container only when its signature changed, so hover/scroll/animation state survives 5 s refreshes. */
  const signatures = new Map();
  function setList(container, signature, build) {
    if (signatures.get(container) === signature) return false;
    signatures.set(container, signature);
    container.replaceChildren(...build());
    return true;
  }

  function segmented(container, options, current, onPick) {
    setList(container, options.map(o => o[0]).join() + '|' + current, () =>
      options.map(([id, label]) => h('button', { class: 'seg' + (id === current ? ' on' : ''), type: 'button', 'aria-pressed': String(id === current), text: label, onclick: () => onPick(id) })));
  }

  /** Persistent bar chart: updates heights in place so 5 s refreshes animate smoothly instead of redrawing. */
  class BarChart {
    constructor(container, opts) { this.container = container; this.opts = opts || {}; this.cols = []; }
    update(bars, peak) {
      if (this.cols.length !== bars.length) {
        this.container.replaceChildren();
        this.container.style.gridTemplateColumns = 'repeat(' + bars.length + ', minmax(0, 1fr))';
        this.cols = bars.map(() => {
          const fill = h('div', { class: 'bar-fill' });
          const label = h('span', { class: 'bar-label' });
          const col = h('div', { class: 'bar-col' }, h('div', { class: 'bar-track' }, fill), label);
          this.container.append(col);
          return { col, fill, label };
        });
      }
      const max = peak || Math.max(1, ...bars.map(b => b.seconds));
      const every = this.opts.labelEvery || 1;
      bars.forEach((bar, i) => {
        const { col, fill, label } = this.cols[i];
        label.textContent = i % every === 0 ? bar.label : '';
        col.classList.toggle('today', !!bar.isCurrent);
        col.title = bar.title || bar.key + ': ' + duration(bar.seconds);
        const pct = bar.seconds > 0 ? Math.max(4, (bar.seconds / max) * 100) : 0;
        requestAnimationFrame(() => { fill.style.height = pct + '%'; });
      });
    }
  }

  /* ---------- skeleton ---------- */

  const MEDAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="9" r="5"/><path d="M8.5 13.5 7 21l5-2.5L17 21l-1.5-7.5"/></svg>';

  const TEMPLATE = `
    <div class="bg" aria-hidden="true"><i class="orb a"></i><i class="orb b"></i></div>
    <svg class="defs" aria-hidden="true"><defs><linearGradient id="ringGradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="stop-a"/><stop offset="1" class="stop-b"/></linearGradient></defs></svg>
    <main class="app">
      <header class="top">
        <div class="brand">
          <svg class="logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M6.5 12.5h2.8l1.7-4 2.4 7 1.6-3h2.5"/></svg>
          <div><h1>DevGlow</h1><p class="date" id="date"></p></div>
        </div>
        <div class="controls">
          <span class="pill" id="pill" role="status"><i class="dot"></i><span id="pillText">Idle</span></span>
          <button class="btn small" id="pauseBtn" type="button">Pause</button>
        </div>
      </header>
      <nav class="tabs" id="tabs" role="tablist" aria-label="DevGlow sections"></nav>

      <section class="view cols" id="view-overview" role="tabpanel">
        <section class="card hero span-2" aria-label="Today's progress">
          <div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="52"/><circle class="arc" id="goalArc" cx="60" cy="60" r="52" stroke="url(#ringGradient)"/></svg>
            <div class="ring-center"><span class="ring-time" id="ringTime">0s</span><span class="ring-sub">today</span></div></div>
          <div class="hero-meta"><p class="goal-line" id="goalLine"></p><p class="goal-hint" id="goalHint"></p></div>
        </section>
        <section class="tiles span-2" aria-label="Summary">
          <div class="card tile"><div class="tile-value" id="tileTotal">0m</div><div class="tile-label">Total coding time</div><div class="tile-sub" id="tileTotalSub"></div></div>
          <div class="card tile"><div class="tile-value"><svg class="flame cold" id="flame" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c.6 3.2-1.4 4.9-3 6.7C7.5 10.4 6 12.2 6 15a6 6 0 0 0 12 0c0-2.4-1.2-4.2-2.4-5.6-.5 1.1-1.3 1.9-2.2 2.3.5-3.4-.2-7.2-1.4-9.7z"/></svg><span id="tileStreak">0</span></div><div class="tile-label">Day streak</div><div class="tile-sub" id="streakSub"></div></div>
          <div class="card tile"><div class="tile-value" id="tileFiles">0</div><div class="tile-label">Files edited today</div></div>
          <div class="card tile"><div class="tile-value" id="tileFocus">0</div><div class="tile-label">Focus sessions today</div><div class="tile-sub" id="tileFocusSub"></div></div>
        </section>
        <section class="card span-2" aria-label="Focus"><div class="mini-focus"><div><div class="tile-label" id="miniPhase">Focus</div><div class="time" id="miniTime"></div></div><div class="btn-row" id="miniActions"></div></div></section>
        <section class="card" aria-label="Insights"><h2>Insights <small>from your data</small></h2><div class="insights" id="insights"></div></section>
        <section class="card"><h2>Past week <small id="weekTotal"></small></h2><div class="bars" id="weekBars" role="img" aria-label="Coding time for the last seven days"></div></section>
        <section class="card span-2" id="filesCard" aria-label="Files edited today"><h2>Edited today</h2><div class="files" id="files"></div></section>
      </section>

      <section class="view cols" id="view-projects" role="tabpanel" hidden>
        <section class="card span-2"><div class="row-between"><h2>Project analytics</h2><div class="seg-group" id="projectRange" role="group" aria-label="Report period"></div></div>
          <p class="summary-line" id="projectSummary"></p><div class="strip" id="projectStrip" aria-hidden="true"></div></section>
        <section class="card span-2"><h2>Projects <small id="projectNote"></small></h2><div class="list" id="projectList"></div></section>
      </section>

      <section class="view cols" id="view-languages" role="tabpanel" hidden>
        <section class="card"><div class="row-between"><h2>Language distribution</h2><div class="seg-group" id="langRange" role="group" aria-label="Report period"></div></div>
          <div class="donut-wrap" id="langDonut"></div></section>
        <section class="card"><h2>History <small>last 14 days</small></h2><div class="bars slim" id="langHistory" role="img" aria-label="Daily coding time by language"></div><div class="legend-list" id="langLegend"></div></section>
      </section>

      <section class="view" id="view-activity" role="tabpanel" hidden>
        <section class="card"><div class="row-between"><h2>Activity history</h2><div class="seg-group" id="activityMode" role="group" aria-label="History period"></div></div>
          <div class="bars" id="historyBars" role="img" aria-label="Coding time history"></div></section>
        <section class="card"><h2>Consistency <small>last 12 weeks</small></h2><div class="heat-wrap"><div class="heat" id="heat" role="img" aria-label="Heatmap of daily coding activity"></div></div>
          <div class="legend" aria-hidden="true">Less <i class="cell"></i><i class="cell l1"></i><i class="cell l2"></i><i class="cell l3"></i><i class="cell l4"></i> More</div></section>
        <section class="card"><h2>Daily rhythm <small>last 30 days, by hour</small></h2><div class="bars slim" id="rhythm" role="img" aria-label="Active time by hour of day"></div></section>
      </section>

      <section class="view" id="view-focus" role="tabpanel" hidden>
        <section class="card focus-hero"><div class="ring" id="focusRing"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="52"/><circle class="arc" id="focusArc" cx="60" cy="60" r="52" stroke="url(#ringGradient)"/></svg>
          <div class="ring-center"><span class="ring-time" id="focusTime">25:00</span></div></div>
          <p class="focus-phase" id="focusPhase"></p><p class="focus-note" id="focusNote"></p><div class="btn-row" id="focusActions"></div></section>
        <section class="tiles"><div class="card tile"><div class="tile-value" id="fToday">0</div><div class="tile-label">Sessions today</div><div class="tile-sub" id="fTodaySub"></div></div>
          <div class="card tile"><div class="tile-value" id="fWeek">0</div><div class="tile-label">Sessions, 7 days</div><div class="tile-sub" id="fWeekSub"></div></div></section>
        <section class="card"><h2>Session history</h2><div class="sessions" id="sessions"></div></section>
      </section>

      <section class="view" id="view-awards" role="tabpanel" hidden><div class="awards" id="awards"></div></section>
      <section class="view cols" id="view-settings" role="tabpanel" hidden><div id="settingsHost" class="view cols span-2"></div></section>

      <p class="foot" id="foot">Stored locally on this machine.</p>
    </main>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>`;

  document.getElementById('root').innerHTML = TEMPLATE;

  const charts = {
    week: new BarChart($('weekBars')),
    history: new BarChart($('historyBars')),
    rhythm: new BarChart($('rhythm'), { labelEvery: 6 })
  };

  /* ---------- tabs ---------- */

  const tabsEl = $('tabs');
  TABS.forEach(([id, label]) => {
    tabsEl.append(h('button', {
      class: 'tab', type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'view-' + id, text: label,
      onclick: () => selectTab(id),
      onkeydown: e => {
        const i = TABS.findIndex(t => t[0] === ui.tab);
        const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
        if (next !== null) { e.preventDefault(); selectTab(TABS[(next + TABS.length) % TABS.length][0]); $('tab-' + ui.tab).focus(); }
      }
    }));
  });

  function selectTab(id) {
    if (!TABS.some(t => t[0] === id)) id = 'overview';
    ui.tab = id;
    persist();
    TABS.forEach(([tabId]) => {
      const active = tabId === id;
      $('view-' + tabId).hidden = !active;
      $('tab-' + tabId).setAttribute('aria-selected', String(active));
      $('tab-' + tabId).tabIndex = active ? 0 : -1;
    });
    $('tab-' + id).scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (state) renderActive();
  }

  /* ---------- focus controls (shared by Overview and Focus tabs) ---------- */

  function focusButtons(snap) {
    const act = action => () => post({ type: 'focus', action });
    const btn = (label, action, cls) => h('button', { class: 'btn ' + (cls || ''), type: 'button', text: label, onclick: act(action) });
    if (snap.phase === 'focus') return [btn('Stop session', 'stop')];
    if (snap.phase === 'shortBreak' || snap.phase === 'longBreak') return [btn('End break', 'skipBreak'), btn('Start focus', 'start', 'primary')];
    if (snap.pendingBreak) return [btn('Start break', 'startBreak', 'primary'), btn('Skip break', 'skipBreak'), btn('Start focus', 'start')];
    return [btn('Start focus', 'start', 'primary')];
  }

  function focusLabels(snap) {
    const minutes = state.focus.config.focusMinutes;
    if (snap.phase === 'focus') return ['Focus session', clock(snap.remainingSeconds), 'Stay with one task until the timer ends.'];
    if (snap.phase === 'shortBreak') return ['Short break', clock(snap.remainingSeconds), 'Step away from the screen.'];
    if (snap.phase === 'longBreak') return ['Long break', clock(snap.remainingSeconds), 'You earned a proper rest.'];
    if (snap.pendingBreak) return ['Break due', clock(0), 'Your session is complete. Start your break when ready.'];
    return ['Ready to focus', clock(minutes * 60), minutes + '-minute sessions. Change this in Settings.'];
  }

  function renderFocus() {
    if (!state) return;
    const snap = state.focus.snapshot;
    const [phaseLabel, timeText, note] = focusLabels(snap);
    const progress = snap.phase === 'idle' || !snap.plannedSeconds ? 0 : 1 - snap.remainingSeconds / snap.plannedSeconds;
    const sig = snap.phase + '|' + !!snap.pendingBreak;

    $('miniPhase').textContent = phaseLabel;
    $('miniTime').textContent = timeText;
    setList($('miniActions'), 'm' + sig, () => focusButtons(snap));

    $('focusTime').textContent = timeText;
    $('focusPhase').textContent = phaseLabel;
    const cycleLimit = Number(state.settings.values['focus.sessionsBeforeLongBreak']);
    $('focusNote').textContent = note + (snap.phase === 'idle' ? ' Cycle: ' + snap.cycleCompleted + ' of ' + cycleLimit + ' before a long break.' : '');
    $('focusArc').style.strokeDashoffset = String(RING * (1 - Math.min(1, Math.max(0, progress))));
    $('focusRing').classList.toggle('break', snap.phase === 'shortBreak' || snap.phase === 'longBreak');
    setList($('focusActions'), 'f' + sig, () => focusButtons(snap));
  }

  /* ---------- views ---------- */

  function renderHeader() {
    const { status, paused } = state.tracking;
    $('pill').className = 'pill' + (status === 'tracking' ? ' on' : paused ? ' paused' : '');
    $('pillText').textContent = STATUS[status] || status;
    $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
    $('date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }

  function renderOverview() {
    const goal = state.goals.dailySeconds;
    const secs = state.today.seconds;
    $('ringTime').textContent = duration(secs, true);
    $('goalArc').style.strokeDashoffset = String(RING * (1 - Math.min(1, secs / goal)));
    $('goalLine').textContent = Math.round((secs / goal) * 100) + '% of ' + duration(goal) + ' goal';
    $('goalHint').textContent = secs >= goal ? 'Goal reached. Anything more is a bonus.' : duration(goal - secs) + ' to go';

    const { current, best, todayQualified, secondsToQualify } = state.streak;
    const minutesLeft = Math.ceil(secondsToQualify / 60);
    $('tileTotal').textContent = duration(state.totals.seconds);
    $('tileTotalSub').textContent = state.totals.activeDays + (state.totals.activeDays === 1 ? ' active day' : ' active days');
    $('tileStreak').textContent = String(current);
    $('flame').classList.toggle('cold', current === 0);
    $('streakSub').textContent = todayQualified ? 'Best ' + best : current > 0 ? 'Code ' + minutesLeft + 'm more to keep it' : 'Code ' + minutesLeft + 'm to start one';
    $('tileFiles').textContent = String(state.today.filesEdited);
    const f = state.focus.summary.today;
    $('tileFocus').textContent = String(f.completed);
    $('tileFocusSub').textContent = duration(f.seconds) + ' focused';

    setList($('insights'), state.insights.map(i => i.id + i.title + i.detail).join('|'), () =>
      state.insights.length === 0
        ? [h('p', { class: 'empty', text: 'Insights appear after a few sessions of coding. They are calculated from your own activity, never estimated.' })]
        : state.insights.map(i => h('div', { class: 'insight ' + i.tone }, h('div', null, h('b', { text: i.title }), h('span', { text: i.detail })))));

    const daily = state.history.daily.slice(-7);
    charts.week.update(daily.map(d => ({ ...d, label: d.label })), Math.max(goal, ...daily.map(d => d.seconds), 1));
    $('weekTotal').textContent = duration(state.weekSeconds) + ' total';

    const showFiles = state.settings.values['dashboard.showRecentFiles'] !== false;
    $('filesCard').hidden = !showFiles;
    if (showFiles) {
      setList($('files'), state.recentFiles.map(x => x.path + x.edits + ago(x.lastEdit)).join('|'), () =>
        state.recentFiles.length === 0
          ? [h('p', { class: 'empty', text: 'Nothing edited yet today. Files you change will appear here.' })]
          : state.recentFiles.map(file => {
              const dot = h('i', { class: 'dotl' });
              dot.style.background = languageColor(file.language);
              return h('button', { class: 'file', type: 'button', title: file.path, onclick: () => post({ type: 'openFile', path: file.path }) },
                dot,
                h('span', { class: 'file-main' }, h('span', { class: 'file-name', text: file.name }), file.folder ? h('span', { class: 'file-folder', text: file.folder }) : null),
                h('span', { class: 'file-meta', text: file.edits + (file.edits === 1 ? ' edit, ' : ' edits, ') + ago(file.lastEdit) }));
            }));
    }
  }

  function currentRange() {
    return ui.range || state.settings.values['dashboard.defaultRange'] || 'week';
  }
  function pickRange(id) { ui.range = id; persist(); renderActive(); }

  function renderProjects() {
    const range = currentRange();
    const report = state.reports[range];
    segmented($('projectRange'), RANGES, range, pickRange);

    const change = report.previousSeconds >= 60 ? Math.round(((report.seconds - report.previousSeconds) / report.previousSeconds) * 100) : null;
    $('projectSummary').replaceChildren(
      h('b', { text: duration(report.seconds) }), 'coded over ' + report.activeDays + (report.activeDays === 1 ? ' active day' : ' active days'),
      change === null ? '' : h('span', { class: change >= 0 ? 'up' : 'down', text: '  ' + (change >= 0 ? '+' : '') + change + '% vs ' + PREVIOUS[range] }));

    setList($('projectStrip'), range + report.projects.map(p => p.key + Math.round(p.percent * 10)).join('|'), () =>
      report.projects.slice(0, 8).map((p, i) => { const seg = h('i', { title: p.name }); seg.style.width = p.percent + '%'; seg.style.background = PALETTE[i % PALETTE.length]; return seg; }));

    const hasAnyTime = state.totals.seconds > 0;
    $('projectNote').textContent = report.projects.length ? 'ranked by time' : '';
    setList($('projectList'), range + report.projects.map(p => [p.key, Math.round(p.seconds / 10), p.changePercent, p.activeDays].join(':')).join('|'), () => {
      if (report.projects.length === 0) {
        return [h('p', { class: 'empty', text: hasAnyTime ? 'No project time in this period. Time recorded before project tracking was added is not attributed to a project.' : 'No project time yet. Open a folder in VS Code and start coding.' })];
      }
      return report.projects.map((p, i) => {
        const color = PALETTE[i % PALETTE.length];
        const dot = h('i', { class: 'dotl' });
        dot.style.background = color;
        const fill = h('div', { class: 'fill' });
        fill.style.background = color;
        fill.dataset.width = p.percent.toFixed(1);
        return h('div', { class: 'prow' },
          h('div', { class: 'prow-head' },
            h('span', { class: 'prow-name' }, dot, h('span', { class: 't', text: p.name }), i === 0 && report.projects.length > 1 ? h('span', { class: 'badge', text: 'Most active' }) : null),
            h('span', { class: 'prow-time', text: duration(p.seconds) })),
          h('div', { class: 'track' }, fill),
          h('div', { class: 'prow-meta' },
            h('span', { text: Math.round(p.percent) + '% of project time' }),
            h('span', { text: p.activeDays + (p.activeDays === 1 ? ' active day' : ' active days') }),
            p.changePercent === null ? null : h('span', { class: p.changePercent >= 0 ? 'up' : 'down', text: (p.changePercent >= 0 ? '+' : '') + p.changePercent + '% vs ' + PREVIOUS[range] })));
      });
    });
    requestAnimationFrame(() => document.querySelectorAll('#projectList .fill').forEach(el => { el.style.width = el.dataset.width + '%'; }));
  }

  function donut(items, centerBig, centerSub) {
    const R = 46, C = 2 * Math.PI * R;
    const total = items.reduce((s, i) => s + i.seconds, 0);
    const svg = sv('svg', { viewBox: '0 0 120 120', class: 'donut', role: 'img', 'aria-label': 'Language distribution' }, sv('circle', { class: 'donut-trk', cx: 60, cy: 60, r: R }));
    let offset = 0;
    for (const item of items) {
      const len = total > 0 ? (item.seconds / total) * C : 0;
      if (len <= 0) continue;
      svg.append(sv('circle', { class: 'donut-seg', cx: 60, cy: 60, r: R, stroke: item.color, 'stroke-dasharray': Math.max(0.5, len - (items.length > 1 ? 1.5 : 0)) + ' ' + C, 'stroke-dashoffset': -offset }, sv('title', null, item.name + ': ' + duration(item.seconds))));
      offset += len;
    }
    svg.append(sv('text', { x: 60, y: 62, class: 'big' }, centerBig), sv('text', { x: 60, y: 73, class: 'sub' }, centerSub));
    return svg;
  }

  function renderLanguages() {
    const range = currentRange();
    const report = state.reports[range];
    segmented($('langRange'), RANGES, range, pickRange);
    const langs = report.languages;
    const total = langs.reduce((s, l) => s + l.seconds, 0);
    setList($('langDonut'), range + langs.map(l => l.id + Math.round(l.seconds / 10)).join('|'), () => {
      if (langs.length === 0) return [h('p', { class: 'empty', text: 'No language time in this period yet.' })];
      const list = h('div', { class: 'lang-list' }, langs.map(l => {
        const dot = h('i', { class: 'dotl' });
        dot.style.background = l.color;
        return h('div', { class: 'lang-row' }, dot, h('span', { class: 'name', text: l.name }), h('span', { class: 'time', text: duration(l.seconds) }), h('span', { class: 'pct', text: Math.round(l.percent) + '%' }));
      }));
      return [donut(langs, duration(total), langs[0].name), list];
    });

    const hist = state.history.languages;
    const colorOf = Object.fromEntries(hist.legend.map(l => [l.id, l.color]));
    const peak = Math.max(1, ...hist.days.map(d => d.total));
    const cols = $('langHistory');
    cols.style.gridTemplateColumns = 'repeat(' + hist.days.length + ', minmax(0, 1fr))';
    setList(cols, hist.days.map(d => d.key + d.parts.map(p => p.id + Math.round(p.seconds / 10)).join(',')).join('|'), () =>
      hist.days.map(day => {
        const track = h('div', { class: 'bar-track' });
        day.parts.forEach(part => {
          if (part.seconds <= 0) return;
          const seg = h('div', { class: 'stack-seg', title: part.id + ': ' + duration(part.seconds) });
          seg.style.height = (part.seconds / peak) * 100 + '%';
          seg.style.background = colorOf[part.id] || languageColor(part.id);
          track.append(seg);
        });
        return h('div', { class: 'bar-col stack-col', title: day.key + ': ' + duration(day.total) }, track, h('span', { class: 'bar-label', text: '' }));
      }));
    setList($('langLegend'), hist.legend.map(l => l.id).join(), () =>
      hist.legend.length === 0 ? [] : hist.legend.map(l => { const sw = h('i', { class: 'swatch' }); sw.style.background = l.color; return h('span', null, sw, l.name); }));
  }

  function renderActivity() {
    segmented($('activityMode'), [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']], ui.activityMode, id => { ui.activityMode = id; persist(); renderActive(); });
    const bars = state.history[ui.activityMode];
    $('historyBars').style.gridTemplateColumns = '';
    charts.history.opts.labelEvery = ui.activityMode === 'weekly' ? 3 : 1;
    charts.history.update(bars, Math.max(...bars.map(b => b.seconds), ui.activityMode === 'daily' ? state.goals.dailySeconds : 1, 1));

    const hs = state.history;
    setList($('heat'), hs.heatmapOffset + ':' + hs.heatmap.map(d => d.level).join(''), () => {
      const cells = [];
      for (let i = 0; i < hs.heatmapOffset; i++) cells.push(h('i', { class: 'cell pad' }));
      hs.heatmap.forEach(d => cells.push(h('i', { class: 'cell l' + d.level, title: d.key + ': ' + (d.seconds > 0 ? duration(d.seconds) : 'no activity') })));
      return cells;
    });

    charts.rhythm.update(hs.rhythm.map((s, hour) => ({ key: String(hour).padStart(2, '0') + ':00', label: String(hour).padStart(2, '0'), seconds: s, title: String(hour).padStart(2, '0') + ':00, ' + duration(s) })));
  }

  function renderFocusStats() {
    const s = state.focus.summary;
    $('fToday').textContent = String(s.today.completed);
    $('fTodaySub').textContent = duration(s.today.seconds) + ' focused';
    $('fWeek').textContent = String(s.week.completed);
    $('fWeekSub').textContent = duration(s.week.seconds) + ' focused';
    setList($('sessions'), s.recent.map(r => r.id + r.completed).join('|') + Math.floor(Date.now() / 60000), () =>
      s.recent.length === 0
        ? [h('p', { class: 'empty', text: 'No sessions yet. Start one to build your focus history.' })]
        : s.recent.map(r => h('div', { class: 'session' },
            h('div', null, h('div', { text: duration(r.actualSeconds) + (r.project ? ' on ' + r.project : '') }), h('div', { class: 'when', text: ago(r.start) })),
            h('span', { class: 'state ' + (r.completed ? 'done' : 'partial'), text: r.completed ? 'Completed' : 'Stopped early' }))));
    renderFocus();
  }

  function renderAwards() {
    const unlocked = state.achievements.filter(a => a.unlockedAt).map(a => a.id);
    const fresh = ui.seen ? unlocked.filter(id => !ui.seen.includes(id)) : [];
    setList($('awards'), state.achievements.map(a => a.id + a.current + (a.unlockedAt ? 1 : 0)).join('|') + fresh.join(), () =>
      state.achievements.map(a => {
        const got = !!a.unlockedAt;
        const medal = h('div', { class: 'medal', 'aria-hidden': 'true' });
        medal.innerHTML = MEDAL;
        const bar = h('div', { class: 'fill' });
        bar.style.width = (got ? 100 : (a.current / a.target) * 100) + '%';
        return h('article', { class: 'card award' + (got ? ' got' : '') + (fresh.includes(a.id) ? ' fresh' : '') },
          h('div', { class: 'head' }, medal, h('h3', { text: a.title })),
          h('p', { text: a.description }),
          h('div', { class: 'track' }, bar),
          h('div', { class: 'prog', text: got ? 'Unlocked ' + new Date(a.unlockedAt).toLocaleDateString() : a.current + ' of ' + a.target + ' ' + a.unit }));
      }));
  }

  /* ---------- settings ---------- */

  const SETTINGS_LAYOUT = [
    ['Tracking', [
      ['dailyGoalMinutes', 'Daily goal', 'minutes'], ['weeklyGoalHours', 'Weekly goal', 'hours'],
      ['streakMinMinutes', 'Minutes needed for a streak day', 'minutes'],
      ['idleDetection', 'Detect idle time', null, 'Stop counting after a period without activity.'],
      ['idleTimeoutSeconds', 'Idle timeout', 'seconds', null, 'idleDetection'],
      ['countReadingAsActivity', 'Count reading as activity', null, 'Scrolling and moving the cursor keep you active.']]],
    ['Working hours', [
      ['workingHours.enabled', 'Only track during working hours', null, 'Time outside this window is never counted.'],
      ['workingHours.start', 'Start', null, null, 'workingHours.enabled'], ['workingHours.end', 'End', null, null, 'workingHours.enabled']]],
    ['Focus timer', [
      ['focus.focusMinutes', 'Focus session', 'minutes'], ['focus.shortBreakMinutes', 'Short break', 'minutes'], ['focus.longBreakMinutes', 'Long break', 'minutes'],
      ['focus.sessionsBeforeLongBreak', 'Sessions before a long break', 'sessions'], ['focus.autoStartBreaks', 'Start breaks automatically']]],
    ['Notifications', [
      ['notifications.focus', 'Focus sessions and breaks'], ['notifications.achievements', 'Achievements'], ['notifications.goal', 'Daily goal reached']]],
    ['Dashboard', [
      ['dashboard.defaultRange', 'Default report period'], ['dashboard.showRecentFiles', 'Show files edited today'], ['showStatusBar', 'Show status bar item']]]
  ];
  const ENUM_LABELS = { day: 'Today', week: 'Last 7 days', month: 'Last 30 days' };
  const controls = {};

  function buildSettings() {
    const host = $('settingsHost');
    const spec = state.settings.spec;
    SETTINGS_LAYOUT.forEach(([title, items]) => {
      const card = h('section', { class: 'card group' }, h('h2', { text: title }));
      items.forEach(([key, label, unit, hint, dependsOn]) => {
        const s = spec[key];
        let input;
        const commit = value => post({ type: 'updateSetting', key, value });
        if (s.type === 'boolean') {
          input = h('input', { type: 'checkbox', id: 's-' + key, onchange: e => commit(e.target.checked) });
        } else if (s.type === 'number') {
          input = h('input', { type: 'number', id: 's-' + key, min: s.min, max: s.max, step: s.step, onchange: e => { const v = Number(e.target.value); if (e.target.value === '' || !Number.isFinite(v)) { render(); } else { commit(v); } } });
        } else if (s.type === 'time') {
          input = h('input', { type: 'time', id: 's-' + key, onchange: e => e.target.value ? commit(e.target.value) : render() });
        } else {
          input = h('select', { id: 's-' + key, onchange: e => commit(e.target.value) }, s.values.map(v => h('option', { value: v, text: ENUM_LABELS[v] || v })));
        }
        const control = s.type === 'boolean' ? h('span', { class: 'switch' }, input, h('i')) : h('span', { class: 'field' }, input, unit ? h('span', { text: unit }) : null);
        const row = h('div', { class: 'setting' }, h('label', { for: 's-' + key }, h('span', { text: label }), hint ? h('span', { class: 'hint', text: hint }) : null), control);
        controls[key] = { input, row, dependsOn, type: s.type };
        card.append(row);
      });
      host.append(card);
    });

    const data = h('section', { class: 'card group span-2' },
      h('h2', { text: 'Data' }),
      h('div', { class: 'setting' }, h('label', null, h('span', { text: 'Export' }), h('span', { class: 'hint', text: 'JSON keeps everything. CSV is one row per measurement, ready for a spreadsheet.' })),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn small', type: 'button', text: 'Export JSON', onclick: () => post({ type: 'export', format: 'json' }) }), h('button', { class: 'btn small', type: 'button', text: 'Export CSV', onclick: () => post({ type: 'export', format: 'csv' }) }))),
      h('div', { class: 'setting' }, h('label', null, h('span', { text: 'Reset all data' }), h('span', { class: 'hint', text: 'Clears time, projects, streaks, focus history and achievements. Settings are kept.' })),
        h('button', { class: 'btn small danger', type: 'button', text: 'Reset…', onclick: () => post({ type: 'reset' }) })));
    host.append(data);
  }

  function renderSettings() {
    if (!controls['dailyGoalMinutes']) buildSettings();
    const values = state.settings.values;
    for (const [key, c] of Object.entries(controls)) {
      if (document.activeElement !== c.input) {
        if (c.type === 'boolean') c.input.checked = !!values[key];
        else c.input.value = String(values[key]);
      }
      const disabled = c.dependsOn ? !values[c.dependsOn] : false;
      c.input.disabled = disabled;
      c.row.classList.toggle('off', disabled);
    }
  }

  /* ---------- orchestration ---------- */

  function renderActive() {
    switch (ui.tab) {
      case 'overview': renderOverview(); renderFocus(); break;
      case 'projects': renderProjects(); break;
      case 'languages': renderLanguages(); break;
      case 'activity': renderActivity(); break;
      case 'focus': renderFocusStats(); break;
      case 'awards': renderAwards(); break;
      case 'settings': renderSettings(); break;
    }
  }

  function trackAchievements() {
    const unlocked = state.achievements.filter(a => a.unlockedAt).map(a => a.id);
    if (ui.seen === null) { ui.seen = unlocked; persist(); return; }
    const fresh = unlocked.filter(id => !ui.seen.includes(id));
    if (fresh.length && ui.tab === 'awards') { renderAwards(); }
    if (fresh.length && ui.tab !== 'awards') {
      toast('Achievement unlocked: ' + state.achievements.find(a => a.id === fresh[0]).title);
      ui.seen = unlocked; persist();
    } else if (ui.tab === 'awards') {
      setTimeout(() => { ui.seen = unlocked; persist(); }, 1500);
    }
  }

  let toastTimer;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function render() {
    renderHeader();
    trackAchievements();
    renderActive();
    $('foot').textContent = state.totals.seconds > 0 ? duration(state.totals.seconds) + ' tracked across ' + state.totals.activeDays + (state.totals.activeDays === 1 ? ' day' : ' days') + '. Stored locally on this machine.' : 'Stored locally on this machine.';
  }

  $('pauseBtn').addEventListener('click', () => { if (state) post({ type: 'setPaused', paused: !state.tracking.paused }); });

  window.addEventListener('message', event => {
    const m = event.data;
    if (!m) return;
    try {
      if (m.type === 'state') { state = m.payload; render(); }
      else if (m.type === 'focus' && state) { state.focus.snapshot = m.payload; renderFocus(); }
      else if (m.type === 'navigate') selectTab(m.tab);
      else if (m.type === 'toast') toast(m.text);
    } catch (err) { console.error('DevGlow render failed', err); }
  });

  selectTab(ui.tab);
  post({ type: 'ready' });
})();
