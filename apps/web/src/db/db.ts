import {
  type DayLog,
  DEFAULT_SLOTS,
  type MealEntry,
  type MealSlot,
  type Settings,
  toLocalDate,
  uuidv7,
} from '@diet/shared';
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

/** Los ajustes se guardan como una única fila con id fijo. */
export interface SettingsRow extends Settings {
  id: 'app';
}

export class DietDB extends Dexie {
  slots!: EntityTable<MealSlot, 'id'>;
  entries!: EntityTable<MealEntry, 'id'>;
  photos!: EntityTable<Photo, 'id'>;
  dayLogs!: EntityTable<DayLog, 'date'>;
  settings!: EntityTable<SettingsRow, 'id'>;

  constructor(name = 'diet-tracker') {
    super(name);
    this.version(1).stores({
      slots: 'id, order',
      entries: 'id, date, &[date+slotId], updatedAt',
      photos: 'id, updatedAt',
      dayLogs: 'date, updatedAt',
    });

    // v2: las franjas se ordenan por hora y tienen vigencia en lugar de `archived`.
    this.version(2)
      .stores({ slots: 'id, updatedAt', settings: 'id' })
      .upgrade(async (tx) => {
        const today = toLocalDate(new Date());
        await tx
          .table('slots')
          .toCollection()
          .modify((s: Record<string, unknown>) => {
            if (s.archived) s.activeUntil = today;
            delete s.archived;
            delete s.order;
          });
      });

    this.on('populate', (tx) => {
      const now = Date.now();
      tx.table<MealSlot>('slots').bulkAdd(
        DEFAULT_SLOTS.map((s, i) => ({
          id: uuidv7(now + i),
          name: s.name,
          time: s.time,
          reminderEnabled: true,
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
