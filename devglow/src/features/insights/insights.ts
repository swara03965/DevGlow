import { addDays, lastNDays, parseDayKey } from '../../core/dates';
import { formatDuration, WEEKDAYS } from '../../core/format';
import { languageInfo } from '../../core/languages';
import { DevGlowSettings } from '../../core/settings';
import { ActivityData, NO_PROJECT_KEY } from '../../data/model';
import { aggregate } from '../activity/aggregate';
import { focusStatsFor } from '../focus/focusStats';

export interface Insight {
  id: string;
  tone: 'positive' | 'neutral' | 'attention';
  title: string;
  detail: string;
}

export interface InsightInput {
  data: ActivityData;
  todayKey: string;
  settings: DevGlowSettings;
  names: Map<string, string>;
}

const MIN_MEANINGFUL_SECONDS = 300;

/** Every insight is derived from stored activity. Nothing here is estimated or generated. */
export function computeInsights({ data, todayKey, settings, names }: InsightInput): Insight[] {
  const out: Insight[] = [];
  const weekKeys = lastNDays(todayKey, 7);
  const prevKeys = lastNDays(addDays(todayKey, -7), 7);
  const week = aggregate(data, weekKeys);
  const prev = aggregate(data, prevKeys);

  // Weekly goal
  const goal = settings.weeklyGoalHours * 3600;
  if (week.seconds >= goal) {
    out.push({ id: 'weekly-goal', tone: 'positive', title: 'Weekly goal reached', detail: `${formatDuration(week.seconds)} of ${formatDuration(goal)} in the last 7 days.` });
  } else if (week.seconds >= goal * 0.7) {
    out.push({
      id: 'weekly-goal', tone: 'positive', title: 'Close to your weekly goal',
      detail: `${formatDuration(goal - week.seconds)} to go (${Math.round((week.seconds / goal) * 100)}% done).`
    });
  }

  // Week over week
  if (prev.seconds >= 600 && week.seconds > 0) {
    const change = Math.round(((week.seconds - prev.seconds) / prev.seconds) * 100);
    if (Math.abs(change) >= 5) {
      out.push({
        id: 'week-change', tone: change > 0 ? 'positive' : 'attention',
        title: `Coding time ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% on last week`,
        detail: `${formatDuration(week.seconds)} in the last 7 days vs ${formatDuration(prev.seconds)} in the 7 before.`
      });
    }
  }

  // Best day
  const best = weekKeys.map(key => ({ key, seconds: data.days[key]?.seconds ?? 0 })).sort((a, b) => b.seconds - a.seconds)[0];
  if (best && best.seconds >= MIN_MEANINGFUL_SECONDS) {
    out.push({
      id: 'best-day', tone: 'neutral', title: 'Most productive day this week',
      detail: `${WEEKDAYS[parseDayKey(best.key).getDay()]}, with ${formatDuration(best.seconds)}.`
    });
  }

  // Top language
  const langTotal = [...week.languages.values()].reduce((a, b) => a + b, 0);
  const topLang = [...week.languages.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topLang && topLang[1] >= MIN_MEANINGFUL_SECONDS) {
    out.push({
      id: 'top-language', tone: 'neutral', title: 'Most-used language',
      detail: `${languageInfo(topLang[0]).name}: ${formatDuration(topLang[1])} (${Math.round((topLang[1] / langTotal) * 100)}% of the last 7 days).`
    });
  }

  // Top project
  const topProject = [...week.projects.entries()].filter(([k]) => k !== NO_PROJECT_KEY).sort((a, b) => b[1] - a[1])[0];
  if (topProject && topProject[1] >= MIN_MEANINGFUL_SECONDS) {
    out.push({
      id: 'top-project', tone: 'neutral', title: 'Most active project',
      detail: `${names.get(topProject[0]) ?? 'Unknown project'}: ${formatDuration(topProject[1])} in the last 7 days.`
    });
  }

  // Peak hour over the last 30 days
  const month = aggregate(data, lastNDays(todayKey, 30));
  const monthTotal = month.hours.reduce((a, b) => a + b, 0);
  if (monthTotal >= 1800) {
    let peak = 0;
    month.hours.forEach((s, h) => {
      if (s > month.hours[peak]) {
        peak = h;
      }
    });
    const hh = (h: number): string => `${String(h % 24).padStart(2, '0')}:00`;
    out.push({
      id: 'peak-hour', tone: 'neutral', title: 'Your peak coding hour',
      detail: `${hh(peak)}–${hh(peak + 1)}, ${Math.round((month.hours[peak] / monthTotal) * 100)}% of your time in the last 30 days.`
    });
  }

  // Focus
  const focus = focusStatsFor(data.focusSessions, weekKeys);
  if (focus.completed > 0) {
    out.push({
      id: 'focus-week', tone: 'positive', title: `${focus.completed} focus session${focus.completed === 1 ? '' : 's'} this week`,
      detail: `${formatDuration(focus.seconds)} of focused time in the last 7 days.`
    });
  }

  return out.slice(0, 6);
}
