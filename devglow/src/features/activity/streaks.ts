import { addDays } from '../../core/dates';

export function computeStreaks(
  days: Record<string, { seconds: number }>,
  todayKey: string,
  minSeconds: number
): { current: number; best: number; todayQualified: boolean } {
  const qualifies = (key: string): boolean => (days[key]?.seconds ?? 0) >= minSeconds;
  const todayQualified = qualifies(todayKey);

  // Current: walk back from today, or from yesterday if today hasn't qualified yet (the streak is still alive).
  let cursor = todayQualified ? todayKey : addDays(todayKey, -1);
  let current = 0;
  while (qualifies(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  // Best: longest run of consecutive qualifying days.
  const keys = Object.keys(days).filter(qualifies).sort();
  let best = 0;
  let run = 0;
  let prev: string | undefined;
  for (const key of keys) {
    run = prev !== undefined && addDays(prev, 1) === key ? run + 1 : 1;
    best = Math.max(best, run);
    prev = key;
  }
  return { current, best: Math.max(best, current), todayQualified };
}
