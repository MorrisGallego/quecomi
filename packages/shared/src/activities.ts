import type { DayLog } from './model';

export const ACTIVITY_IDS = [
  'gym',
  'run',
  'walk',
  'bike',
  'swim',
  'yoga',
  'sport',
  'other',
] as const;
export type Activity = (typeof ACTIVITY_IDS)[number];

export interface ActivityOption {
  id: Activity;
  emoji: string;
  text: string;
}

export const ACTIVITIES: readonly ActivityOption[] = [
  { id: 'gym', emoji: '🏋️', text: 'Gimnasio' },
  { id: 'run', emoji: '🏃', text: 'Correr' },
  { id: 'walk', emoji: '🚶', text: 'Caminar' },
  { id: 'bike', emoji: '🚴', text: 'Bici' },
  { id: 'swim', emoji: '🏊', text: 'Nadar' },
  { id: 'yoga', emoji: '🧘', text: 'Yoga' },
  { id: 'sport', emoji: '⚽', text: 'Deporte' },
  { id: 'other', emoji: '✨', text: 'Otra' },
];

/** Duraciones rápidas en minutos. */
export const ACTIVITY_DURATIONS = [15, 30, 45, 60, 90] as const;

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/**
 * Actividades de un día. Los registros anteriores a esta lista solo tenían
 * `gym`: se interpretan como "Gimnasio".
 */
export function dayActivities(log: Pick<DayLog, 'activities' | 'gym'>): Activity[] {
  if (log.activities) return log.activities.filter((a) => ACTIVITY_IDS.includes(a));
  return log.gym ? ['gym'] : [];
}

/** ¿Hubo actividad física ese día (aunque solo se escribiera texto)? */
export function hasActivity(log: Pick<DayLog, 'activities' | 'gym' | 'exercise'>): boolean {
  return dayActivities(log).length > 0 || !!log.exercise?.trim();
}

export function activityNames(ids: readonly Activity[]): string[] {
  return ACTIVITIES.filter((a) => ids.includes(a.id)).map((a) => a.text);
}
