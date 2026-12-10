/** Local-calendar day helpers. A "day key" is a YYYY-MM-DD string in the user's local time zone. */

const pad = (n: number): string => String(n).padStart(2, '0');

export function dayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Adds whole calendar days (DST-safe because it goes through setDate). */
export function addDays(key: string, days: number): string {
  const date = parseDayKey(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** Returns `count` keys ending at `endKey`, oldest first. */
export function lastNDays(endKey: string, count: number): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    keys.push(addDays(endKey, -i));
  }
  return keys;
}

export const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
