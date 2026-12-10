import { emptyData, emptyDay, ActivityData } from '../data/model';
import { DevGlowSettings, buildSettings, flatSettings } from '../core/settings';

export const TODAY = '2026-12-10';
export const defaultSettings = (): DevGlowSettings => buildSettings(flatSettings(() => undefined));

export function dataWith(days: Record<string, number>): ActivityData {
  const data = emptyData();
  for (const [key, seconds] of Object.entries(days)) {
    const d = emptyDay();
    d.seconds = seconds;
    data.days[key] = d;
    data.lifetimeSeconds += seconds;
  }
  return data;
}
