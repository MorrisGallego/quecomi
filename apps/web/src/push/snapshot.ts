import type { LocalDate } from '@diet/shared';
import type { DietDB } from '../db/db';
import { loadDay } from '../db/repo';
import type { DaySnapshot } from './schedule';

/** Estado del día para componer un aviso (lo usa el service worker). */
export async function daySnapshot(db: DietDB, date: LocalDate): Promise<DaySnapshot> {
  const { slots, entries } = await loadDay(db, date);
  return { date, slots: slots.map((s) => ({ id: s.id, name: s.name, logged: entries.has(s.id) })) };
}

/** Resuelve la clave aleatoria de un aviso a la comida (o "eod") de este dispositivo. */
export async function targetForKey(db: DietDB, key: string): Promise<string | null> {
  const row = await db.push.get('me');
  if (!row) return null;
  return Object.entries(row.keys).find(([, k]) => k === key)?.[0] ?? null;
}
