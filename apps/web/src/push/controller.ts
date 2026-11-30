import { liveQuery } from 'dexie';
import type { DietDB } from '../db/db';
import { type PushHttp, refreshSchedule, sendSkips } from './client';

/**
 * Mantiene el registro de avisos al día mientras la app está abierta:
 * - reenvía el horario cuando cambian las comidas o los ajustes;
 * - avisa de las comidas ya registradas hoy para que no se recuerden.
 */
export function startPushController(db: DietDB, http: PushHttp): () => void {
  const timers: Record<string, ReturnType<typeof setTimeout>> = {};
  const debounce = (name: string, ms: number, fn: () => Promise<unknown>) => {
    clearTimeout(timers[name]);
    timers[name] = setTimeout(() => {
      fn().catch((err) => console.warn(`[avisos] ${name}:`, err));
    }, ms);
  };

  let first = true;
  const schedule = liveQuery(async () => {
    const [slots, settings, push] = await Promise.all([
      db.slots.toArray(),
      db.settings.get('app'),
      db.push.get('me'),
    ]);
    // Huella de lo que afecta al horario.
    return JSON.stringify([
      slots.map((s) => [s.id, s.time, s.reminderEnabled, s.activeFrom, s.activeUntil]),
      settings && [settings.remindersEnabled, settings.reminderDelayMin, settings.endOfDayReminder],
      push?.deviceId,
    ]);
  }).subscribe(() => {
    // Al arrancar se refresca también (la zona horaria o la suscripción pueden haber cambiado).
    debounce('horario', first ? 1000 : 3000, () => refreshSchedule(db, http));
    first = false;
  });

  // Cualquier registro creado o editado (local o recibido por sincronización).
  const entries = liveQuery(() => db.entries.orderBy('updatedAt').last()).subscribe(() =>
    debounce('descartes', 1500, () => sendSkips(db, http)),
  );
  // Y al cambiar de día con la app abierta.
  const daily = setInterval(() => debounce('descartes', 0, () => sendSkips(db, http)), 10 * 60_000);

  return () => {
    schedule.unsubscribe();
    entries.unsubscribe();
    clearInterval(daily);
    for (const t of Object.values(timers)) clearTimeout(t);
  };
}
