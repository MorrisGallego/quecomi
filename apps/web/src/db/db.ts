import { type DayLog, DEFAULT_SLOTS, type MealEntry, type MealSlot, uuidv7 } from '@diet/shared';
import Dexie, { type EntityTable } from 'dexie';

export interface Photo {
  id: string;
  /** Imagen comprimida (WebP/JPEG), lado mayor ≤ 1600 px. */
  blob: Blob;
  /** Miniatura, lado mayor ≤ 320 px. */
  thumb: Blob;
  updatedAt: number;
  deleted: boolean;
}

export class DietDB extends Dexie {
  slots!: EntityTable<MealSlot, 'id'>;
  entries!: EntityTable<MealEntry, 'id'>;
  photos!: EntityTable<Photo, 'id'>;
  dayLogs!: EntityTable<DayLog, 'date'>;

  constructor(name = 'diet-tracker') {
    super(name);
    this.version(1).stores({
      slots: 'id, order',
      entries: 'id, date, &[date+slotId], updatedAt',
      photos: 'id, updatedAt',
      dayLogs: 'date, updatedAt',
    });

    this.on('populate', (tx) => {
      const now = Date.now();
      tx.table<MealSlot>('slots').bulkAdd(
        DEFAULT_SLOTS.map((s, i) => ({
          id: uuidv7(now + i),
          name: s.name,
          time: s.time,
          order: i,
          reminderEnabled: true,
          archived: false,
          updatedAt: now,
        })),
      );
    });
  }
}

export const db = new DietDB();

/** Pide al navegador que no borre los datos locales bajo presión de espacio. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
