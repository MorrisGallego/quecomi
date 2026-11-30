import type { KeyBundle } from '@diet/crypto';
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

/**
 * Marca de cambio pendiente de sincronizar. Los hooks la ponen a 1 en cada
 * escritura local; la sincronización escribe los datos recibidos con 0.
 */
export interface Dirty {
  _dirty?: 0 | 1;
}

/** Cuenta de sincronización de este dispositivo (una sola fila). */
export interface AccountRow {
  id: 'me';
  username: string;
  token: string;
  bundle: KeyBundle;
  /** Claves no exportables: se guardan como CryptoKey para no pedir la contraseña cada vez. */
  dek: CryptoKey;
  idKey: CryptoKey;
  /** Última revisión del servidor aplicada. */
  lastRev: number;
  lastSyncAt?: number;
  /** La sesión caducó o se cerró en el servidor: hay que volver a entrar. */
  needsLogin?: boolean;
}

const REMOTE = Symbol('remote');
type Tagged = { [REMOTE]?: true };
const isRemote = (tx: unknown) => !!(tx as Tagged | undefined)?.[REMOTE];

/**
 * Marca la transacción actual como escritura de datos recibidos del servidor:
 * los hooks no la marcan como pendiente de subir. Llamar dentro de `db.transaction`.
 */
export function markRemoteTransaction(): void {
  const tx = Dexie.currentTransaction as unknown as Tagged | null;
  if (!tx) throw new Error('markRemoteTransaction fuera de una transacción');
  tx[REMOTE] = true;
}

/** Registro de este dispositivo para recibir avisos (una sola fila, no se sincroniza). */
export interface PushRow {
  id: 'me';
  deviceId: string;
  secret: string;
  endpoint: string;
  /** Clave aleatoria de cada aviso: id de comida o "eod" (resumen del día) → clave. */
  keys: Record<string, string>;
  /** Descartes ya enviados al servidor: "fecha|clave". */
  skipsSent: string[];
}

export const SYNCED_TABLES = ['slots', 'entries', 'photos', 'dayLogs', 'settings'] as const;

/** Los ajustes se guardan como una única fila con id fijo. */
export interface SettingsRow extends Settings {
  id: 'app';
}

export class DietDB extends Dexie {
  slots!: EntityTable<MealSlot & Dirty, 'id'>;
  entries!: EntityTable<MealEntry & Dirty, 'id'>;
  photos!: EntityTable<Photo & Dirty, 'id'>;
  dayLogs!: EntityTable<DayLog & Dirty, 'date'>;
  settings!: EntityTable<SettingsRow & Dirty, 'id'>;
  account!: EntityTable<AccountRow, 'id'>;
  push!: EntityTable<PushRow, 'id'>;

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

    // v3: sincronización. Todo lo existente queda pendiente de subir.
    this.version(3)
      .stores({
        slots: 'id, updatedAt, _dirty',
        entries: 'id, date, &[date+slotId], updatedAt, _dirty',
        photos: 'id, updatedAt, _dirty',
        dayLogs: 'date, updatedAt, _dirty',
        settings: 'id, _dirty',
        account: 'id',
      })
      .upgrade(async (tx) => {
        for (const t of SYNCED_TABLES) {
          await tx
            .table(t)
            .toCollection()
            .modify((r: Dirty) => {
              r._dirty = 1;
            });
        }
      });

    // v4: avisos push de este dispositivo.
    this.version(4).stores({ push: 'id' });

    for (const t of SYNCED_TABLES) {
      const table = this.table<Dirty>(t);
      // Toda escritura local queda pendiente. Ojo: un `put` de un objeto completo
      // llega como `updating` con `_dirty` "borrado", así que no se respeta lo que
      // traiga la modificación: solo las transacciones remotas fijan `_dirty` a mano.
      table.hook('creating', (_pk, obj, tx) => {
        if (!isRemote(tx)) obj._dirty = 1;
      });
      table.hook('updating', (_mods, _pk, _obj, tx) => (isRemote(tx) ? undefined : { _dirty: 1 }));
    }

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
