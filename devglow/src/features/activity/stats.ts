import { addDays, lastNDays, parseDayKey } from '../../core/dates';
import { MONTHS, WEEKDAYS } from '../../core/format';
import { languageInfo } from '../../core/languages';
import { DevGlowSettings, RangeId } from '../../core/settings';
import { ActivityData, NO_PROJECT_KEY, ProjectMeta } from '../../data/model';
import { AchievementStatus, evaluateAchievements } from '../achievements/achievements';
import { FocusSnapshot } from '../focus/focusMachine';
import { buildFocusSummary } from '../focus/focusStats';
import { computeInsights, Insight } from '../insights/insights';
import { aggregate } from './aggregate';
import { computeStreaks } from './streaks';
import { TrackingStatus } from './trackingStatus';

export type { RangeId };
export { computeStreaks };
export const RANGE_DAYS: Record<RangeId, number> = { day: 1, week: 7, month: 30 };
const HEATMAP_DAYS = 84;

export interface StatsInput {
  data: ActivityData;
  todayKey: string;
  settings: DevGlowSettings;
  status: TrackingStatus;
  focus: FocusSnapshot;
  /** Turns an absolute path into something friendly (e.g. workspace-relative). Injected to keep this module vscode-free. */
  describePath: (absolutePath: string) => { name: string; folder: string };
}

export interface ProjectRow { key: string; name: string; seconds: number; percent: number; previousSeconds: number; changePercent: number | null; activeDays: number }
export interface LanguageRow { id: string; name: string; color: string; seconds: number; percent: number }
export interface RangeReport { seconds: number; previousSeconds: number; activeDays: number; projects: ProjectRow[]; languages: LanguageRow[] }
export interface Bar { key: string; label: string; seconds: number; isCurrent: boolean }

export interface DashboardState {
  generatedAt: number;
  tracking: { status: TrackingStatus; paused: boolean };
  goals: { dailySeconds: number; weeklySeconds: number };
  today: { seconds: number; filesEdited: number };
  totals: { seconds: number; activeDays: number; projects: number };
  streak: { current: number; best: number; todayQualified: boolean; secondsToQualify: number };
  weekSeconds: number;
  reports: Record<RangeId, RangeReport>;
  history: {
    daily: Bar[];
    weekly: Bar[];
    monthly: Bar[];
    heatmap: { key: string; seconds: number; level: number }[];
    heatmapOffset: number;
    rhythm: number[]; // active seconds per hour of day, last 30 days
    languages: {
      legend: { id: string; name: string; color: string }[];
      days: { key: string; label: string; total: number; parts: { id: string; seconds: number }[] }[];
    };
  };
  focus: {
    snapshot: FocusSnapshot;
    config: { focusMinutes: number; shortBreakMinutes: number; longBreakMinutes: number };
    summary: ReturnType<typeof buildFocusSummary>;
  };
  insights: Insight[];
  achievements: AchievementStatus[];
  recentFiles: { path: string; name: string; folder: string; edits: number; lastEdit: number; language: string }[];
}

function heatLevel(seconds: number, goal: number): number {
  if (seconds <= 0) {
    return 0;
  }
  const ratio = seconds / goal;
  return ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 1 ? 3 : 4;
}

/** Display names for projects; two folders with the same name get their parent folder appended. */
export function projectNames(projects: Record<string, ProjectMeta>): Map<string, string> {
  const counts = new Map<string, number>();
  for (const p of Object.values(projects)) {
    counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  }
  const names = new Map<string, string>();
  for (const [key, p] of Object.entries(projects)) {
    const parent = p.path.split(/[\\/]/).filter(Boolean).slice(-2, -1)[0];
    names.set(key, (counts.get(p.name) ?? 0) > 1 && parent ? `${p.name} (${parent})` : p.name);
  }
  return names;
}

export function periodKeys(range: RangeId, todayKey: string): { current: string[]; previous: string[] } {
  const n = RANGE_DAYS[range];
  return { current: lastNDays(todayKey, n), previous: lastNDays(addDays(todayKey, -n), n) };
}

function buildReport(data: ActivityData, range: RangeId, todayKey: string, names: Map<string, string>): RangeReport {
  const { current, previous } = periodKeys(range, todayKey);
  const cur = aggregate(data, current);
  const prev = aggregate(data, previous);

  const projectTotal = [...cur.projects.values()].reduce((a, b) => a + b, 0);
  const projects = [...cur.projects.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map<ProjectRow>(([key, seconds]) => {
      const before = prev.projects.get(key) ?? 0;
      return {
        key,
        name: key === NO_PROJECT_KEY ? 'No project' : names.get(key) ?? 'Unknown project',
        seconds,
        percent: projectTotal > 0 ? (seconds / projectTotal) * 100 : 0,
        previousSeconds: before,
        changePercent: before >= 60 ? Math.round(((seconds - before) / before) * 100) : null,
        activeDays: cur.projectDays.get(key) ?? 0
      };
    });

  const langTotal = [...cur.languages.values()].reduce((a, b) => a + b, 0);
  const languages = [...cur.languages.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map<LanguageRow>(([id, seconds]) => ({ ...languageInfo(id), seconds, percent: langTotal > 0 ? (seconds / langTotal) * 100 : 0 }));

  return { seconds: cur.seconds, previousSeconds: prev.seconds, activeDays: cur.activeDays, projects, languages };
}

const sumSeconds = (data: ActivityData, keys: string[]): number => keys.reduce((s, k) => s + (data.days[k]?.seconds ?? 0), 0);

function buildHistory(data: ActivityData, todayKey: string, goal: number) {
  const daily = lastNDays(todayKey, 14).map<Bar>(key => ({
    key, label: WEEKDAYS[parseDayKey(key).getDay()].slice(0, 2), seconds: data.days[key]?.seconds ?? 0, isCurrent: key === todayKey
  }));

  const weekly: Bar[] = [];
  for (let i = 11; i >= 0; i--) {
    const end = addDays(todayKey, -7 * i);
    const start = parseDayKey(addDays(end, -6));
    weekly.push({
      key: end, label: `${MONTHS[start.getMonth()]} ${start.getDate()}`, seconds: sumSeconds(data, lastNDays(end, 7)), isCurrent: i === 0
    });
  }

  const monthly: Bar[] = [];
  const today = parseDayKey(todayKey);
  for (let i = 5; i >= 0; i--) {
    const m = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const prefix = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-`;
    const seconds = Object.entries(data.days).reduce((s, [k, d]) => (k.startsWith(prefix) ? s + d.seconds : s), 0);
    monthly.push({ key: prefix.slice(0, 7), label: MONTHS[m.getMonth()], seconds, isCurrent: i === 0 });
  }

  const heatKeys = lastNDays(todayKey, HEATMAP_DAYS);
  const heatmap = heatKeys.map(key => ({
    key, seconds: data.days[key]?.seconds ?? 0, level: heatLevel(data.days[key]?.seconds ?? 0, goal)
  }));

  // Language history: stacked daily bars for the top five languages of the last 14 days.
  const histKeys = lastNDays(todayKey, 14);
  const top = [...aggregate(data, histKeys).languages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id);
  const days = histKeys.map(key => {
    const perLang = aggregate(data, [key]).languages;
    const parts = top.map(id => ({ id, seconds: perLang.get(id) ?? 0 }));
    const rest = [...perLang.entries()].reduce((s, [id, v]) => (top.includes(id) ? s : s + v), 0);
    if (rest > 0) {
      parts.push({ id: 'rest', seconds: rest });
    }
    return { key, label: WEEKDAYS[parseDayKey(key).getDay()].slice(0, 2), total: data.days[key]?.seconds ?? 0, parts };
  });
  const hasRest = days.some(d => d.parts.some(p => p.id === 'rest'));
  const legend = [...top, ...(hasRest ? ['rest'] : [])].map(id => {
    const { name, color } = languageInfo(id);
    return { id, name, color };
  });

  return {
    daily, weekly, monthly, heatmap,
    heatmapOffset: parseDayKey(heatKeys[0]).getDay(),
    rhythm: aggregate(data, lastNDays(todayKey, 30)).hours,
    languages: { legend, days }
  };
}

export function buildDashboardState(input: StatsInput): DashboardState {
  const { data, todayKey, settings } = input;
  const today = data.days[todayKey];
  const dailyGoal = settings.dailyGoalMinutes * 60;
  const streakMin = settings.streakMinMinutes * 60;
  const streaks = computeStreaks(data.days, todayKey, streakMin);
  const names = projectNames(data.projects);
  const weekKeys = lastNDays(todayKey, 7);

  const reports = {
    day: buildReport(data, 'day', todayKey, names),
    week: buildReport(data, 'week', todayKey, names),
    month: buildReport(data, 'month', todayKey, names)
  };

  const recentFiles = Object.entries(today?.files ?? {})
    .sort((a, b) => b[1].lastEdit - a[1].lastEdit)
    .slice(0, 8)
    .map(([path, f]) => ({ path, ...input.describePath(path), edits: f.edits, lastEdit: f.lastEdit, language: f.language }));

  const focusSummary = buildFocusSummary(data.focusSessions, todayKey);

  return {
    generatedAt: Date.now(),
    tracking: { status: input.status, paused: data.meta.paused },
    goals: { dailySeconds: dailyGoal, weeklySeconds: settings.weeklyGoalHours * 3600 },
    today: { seconds: today?.seconds ?? 0, filesEdited: Object.keys(today?.files ?? {}).length },
    totals: {
      seconds: data.lifetimeSeconds,
      activeDays: Object.values(data.days).filter(d => d.seconds >= 60).length,
      projects: Object.keys(data.projects).filter(k => k !== NO_PROJECT_KEY).length
    },
    streak: { ...streaks, secondsToQualify: Math.max(0, Math.ceil(streakMin - (today?.seconds ?? 0))) },
    weekSeconds: sumSeconds(data, weekKeys),
    reports,
    history: buildHistory(data, todayKey, dailyGoal),
    focus: {
      snapshot: input.focus,
      config: {
        focusMinutes: settings.focus.focusMinutes,
        shortBreakMinutes: settings.focus.shortBreakMinutes,
        longBreakMinutes: settings.focus.longBreakMinutes
      },
      summary: focusSummary
    },
    insights: computeInsights({ data, todayKey, settings, names }),
    achievements: evaluateAchievements(data, settings, todayKey),
    recentFiles: settings.dashboard.showRecentFiles ? recentFiles : []
  };
}
