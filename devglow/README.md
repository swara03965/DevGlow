# DevGlow

A developer productivity platform for VS Code: project and language analytics, focus sessions, insights, and achievements. Everything is computed from your real editor activity and stored locally in VS Code's `globalState`. No network access, no telemetry, no runtime dependencies.

## What's in 0.2

| Area | What you get |
|---|---|
| **Overview** | Goal ring, total time, streak, files edited, focus sessions, data-driven insights, recent files |
| **Projects** | Time per workspace folder for today / 7 days / 30 days, ranking, share bar, change vs the previous period |
| **Languages** | Time and percentage per language (language id plus file-extension fallback), donut chart, 14-day stacked history |
| **Activity** | Daily, weekly and monthly history, 12-week heatmap, hour-of-day rhythm |
| **Focus** | Pomodoro timer (focus, short break, long break), history, daily and weekly focus stats, notifications |
| **Achievements** | First session, 7- and 30-day streaks, 100 hours, 10 projects, first focus session, goal reached |
| **Settings** | Every option editable in the dashboard; stored in VS Code settings. JSON and CSV export, confirmed reset |
| **Controls** | Pause/resume, start/stop focus from the dashboard, status bar menu, view toolbar and Command Palette |

The dashboard also opens as an editor tab (`DevGlow: Open Dashboard in Editor`) for a two-column layout.

## How time is counted (and never double-counted)

A single function (`data/credit.ts`) is the only place active time is added. Each 5 s tick credits exactly one day, one hour bucket, one language and one project, so for tracked data `total = sum(languages) = sum(projects)`.

A tick counts only when: tracking is not paused, the clock is inside working hours (if enabled), the window is focused, and (if idle detection is on) there was activity within the idle timeout. Gaps over 15 s (sleep, host stall) are never credited. Days use the local calendar date, so midnight and DST changes land on the right day.

The project is the workspace folder containing the active file (multi-root aware). Files outside any folder fall back to the first folder, then "No project". Terminal-only work is not counted (the API cannot observe it).

Time recorded by version 0.1 has no project attribution; it still counts toward totals, streaks and languages.

## Commands

`Open Dashboard`, `Open Dashboard in Editor`, `Open DevGlow Settings`, `Pause / Resume / Toggle Tracking`, `Start / Stop Focus Session`, `Start Break`, `Skip or End Break`, `Show Controls`, `Export Data as JSON / CSV`, `Reset All Data`.

## Data

- JSON export contains everything. CSV is long format: `date,metric,name,value` with metrics `coding_seconds`, `project_seconds`, `language_seconds`, `files_edited`, `focus_sessions_completed`, `focus_seconds`.
- Storage is pruned to 400 days; per-file detail to 30 days. Lifetime totals and unlocked achievements are permanent.
- Stored data is validated on load; malformed entries are dropped, never thrown on.

## Architecture

```
src/
  extension.ts, commands.ts      composition root and the full command surface
  core/                          dates, format, languages, settings (spec + validation), config, logger
  data/                          model (schema v2, sanitize, prune), credit (the only time-writing code), activityStore
  features/
    activity/                    tracker, aggregate, streaks, stats (dashboard state), status bar
    focus/                       focusMachine (pure state machine), focusStats, focusController
    insights/                    insights from stored data
    achievements/                definitions + milestone service
    data/                        exporter (JSON/CSV), export command
  views/                         dashboardController (multi-webview host), messages (validator), sidebar + panel, html shell
media/webview/                   dashboard.css / dashboard.js
scripts/                         integration + UI harnesses
```

Rules: pure logic never imports `vscode`; the webview is untrusted (nonce CSP, `textContent` only, every message validated, `openFile` limited to recorded paths, settings validated against one spec shared with `package.json` by a test).

## Develop

```bash
npm install
npm test                          # compile + 40 unit tests
node scripts/integration.js       # real tracker/store/focus vs mocked VS Code + fake clock
npm i --no-save jsdom && node scripts/ui-smoke.js
# F5 in VS Code to launch the Extension Development Host
npm run package                   # builds the .vsix
```
