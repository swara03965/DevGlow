import { canonicalLanguage } from '../../core/languages';
import { ActivityData } from '../../data/model';

export interface Aggregate {
  seconds: number;
  activeDays: number; // days with at least a minute of coding
  projects: Map<string, number>;
  projectDays: Map<string, number>;
  languages: Map<string, number>;
  hours: number[];
}

const bump = <K>(map: Map<K, number>, key: K, by: number): void => {
  map.set(key, (map.get(key) ?? 0) + by);
};

/** Sums activity over a set of day keys. Languages are canonicalised so legacy ids merge. */
export function aggregate(data: ActivityData, keys: string[]): Aggregate {
  const agg: Aggregate = {
    seconds: 0, activeDays: 0, projects: new Map(), projectDays: new Map(), languages: new Map(), hours: new Array<number>(24).fill(0)
  };
  for (const key of keys) {
    const day = data.days[key];
    if (!day) {
      continue;
    }
    agg.seconds += day.seconds;
    if (day.seconds >= 60) {
      agg.activeDays++;
    }
    day.hours.forEach((s, i) => (agg.hours[i] += s));
    for (const [project, secs] of Object.entries(day.projects)) {
      bump(agg.projects, project, secs);
      if (secs >= 60) {
        bump(agg.projectDays, project, 1);
      }
    }
    for (const [lang, secs] of Object.entries(day.languages)) {
      bump(agg.languages, canonicalLanguage(lang), secs);
    }
  }
  return agg;
}
