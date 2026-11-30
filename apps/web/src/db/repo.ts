import {
  type DayLog,
  type LocalDate,
  type MealEntry,
  type MealSlot,
  timeToMinutes,
  uuidv7,
} from '@diet/shared';
import type { DietDB, Photo } from './db';

export function emptyDayLog(date: LocalDate): DayLog {
  return { date, gym: false, exercise: '', notes: '', updatedAt: 0 };
}

/** Franjas activas ordenadas. */
export async function listActiveSlots(db: DietDB): Promise<MealSlot[]> {
  const all = await db.slots.orderBy('order').toArray();
  return all.filter((s) => !s.archived);
}

/** Registros no borrados de un día, indexados por franja. */
export async function entriesForDate(db: DietDB, date: LocalDate): Promise<Map<string, MealEntry>> {
  const rows = await db.entries.where('date').equals(date).toArray();
  return new Map(rows.filter((e) => !e.deleted).map((e) => [e.slotId, e]));
}

export interface SaveMealInput {
  date: LocalDate;
  slotId: string;
  description: string;
  /** `undefined` = no tocar la foto; `null` = quitarla; Photo = reemplazarla. */
  photo?: Pick<Photo, 'blob' | 'thumb'> | null;
}

/** Crea o actualiza el registro de una franja en un día. */
export async function saveMeal(db: DietDB, input: SaveMealInput): Promise<MealEntry> {
  const description = input.description.trim();
  if (!description && !input.photo) {
    throw new Error('Añade una descripción o una foto');
  }
  return db.transaction('rw', db.entries, db.photos, async () => {
    const now = Date.now();
    const existing = await db.entries.where({ date: input.date, slotId: input.slotId }).first();

    let photoId = existing?.deleted ? undefined : existing?.photoId;
    if (input.photo !== undefined) {
      if (photoId) await softDeletePhoto(db, photoId, now);
      photoId = undefined;
      if (input.photo) {
        photoId = uuidv7(now);
        await db.photos.add({ id: photoId, ...input.photo, updatedAt: now, deleted: false });
      }
    }

    const entry: MealEntry = {
      id: existing?.id ?? uuidv7(now),
      date: input.date,
      slotId: input.slotId,
      description,
      photoId,
      createdAt: existing && !existing.deleted ? existing.createdAt : now,
      updatedAt: now,
      deleted: false,
    };
    await db.entries.put(entry);
    return entry;
  });
}

/** Borrado lógico (tombstone) para que se propague en la sincronización. */
export async function deleteMeal(db: DietDB, date: LocalDate, slotId: string): Promise<void> {
  await db.transaction('rw', db.entries, db.photos, async () => {
    const existing = await db.entries.where({ date, slotId }).first();
    if (!existing || existing.deleted) return;
    const now = Date.now();
    if (existing.photoId) await softDeletePhoto(db, existing.photoId, now);
    await db.entries.put({
      ...existing,
      description: '',
      photoId: undefined,
      deleted: true,
      updatedAt: now,
    });
  });
}

async function softDeletePhoto(db: DietDB, id: string, now: number) {
  const empty = new Blob([]);
  await db.photos.update(id, { blob: empty, thumb: empty, deleted: true, updatedAt: now });
}

export async function getDayLog(db: DietDB, date: LocalDate): Promise<DayLog> {
  return (await db.dayLogs.get(date)) ?? emptyDayLog(date);
}

export async function updateDayLog(
  db: DietDB,
  date: LocalDate,
  patch: Partial<Omit<DayLog, 'date' | 'updatedAt'>>,
): Promise<DayLog> {
  return db.transaction('rw', db.dayLogs, async () => {
    const current = await getDayLog(db, date);
    const next: DayLog = { ...current, ...patch, date, updatedAt: Date.now() };
    await db.dayLogs.put(next);
    return next;
  });
}

export type SlotStatus = 'done' | 'late' | 'pending';

/** Estado de una franja: registrada, atrasada (ya pasó su hora) o pendiente. */
export function slotStatus(
  slot: Pick<MealSlot, 'time'>,
  entry: MealEntry | undefined,
  date: LocalDate,
  now: Date,
  today: LocalDate,
): SlotStatus {
  if (entry) return 'done';
  if (date < today) return 'late';
  if (date > today) return 'pending';
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes > timeToMinutes(slot.time) ? 'late' : 'pending';
}
