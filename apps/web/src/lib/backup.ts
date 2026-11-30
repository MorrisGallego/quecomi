import type { DayLog, MealEntry, MealSlot, Settings } from '@diet/shared';
import type { DietDB, Photo } from '../db/db';

export const BACKUP_FORMAT = 'diet-tracker-backup';
export const BACKUP_VERSION = 1;

interface EncodedBlob {
  type: string;
  /** Contenido en base64. */
  data: string;
}

interface BackupPhoto {
  id: string;
  updatedAt: number;
  deleted: boolean;
  blob: EncodedBlob;
  thumb: EncodedBlob;
}

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  slots: MealSlot[];
  entries: MealEntry[];
  dayLogs: DayLog[];
  settings: Settings | null;
  photos: BackupPhoto[];
}

// ─── Base64 de binarios ──────────────────────────────────────────────────────

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function encodeBlob(blob: Blob): Promise<EncodedBlob> {
  return { type: blob.type, data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) };
}

function decodeBlob(e: EncodedBlob): Blob {
  return new Blob([base64ToBytes(e.data) as BlobPart], { type: e.type });
}

// ─── Exportar ────────────────────────────────────────────────────────────────

export async function createBackup(db: DietDB): Promise<Backup> {
  const [slots, entries, dayLogs, settingsRow, photos] = await Promise.all([
    db.slots.toArray(),
    db.entries.toArray(),
    db.dayLogs.toArray(),
    db.settings.get('app'),
    db.photos.toArray(),
  ]);
  let settings: Settings | null = null;
  if (settingsRow) {
    const { id: _, ...rest } = settingsRow;
    settings = rest;
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    slots,
    entries,
    dayLogs,
    settings,
    photos: await Promise.all(
      photos.map(async (p) => ({
        id: p.id,
        updatedAt: p.updatedAt,
        deleted: p.deleted,
        blob: await encodeBlob(p.blob),
        thumb: await encodeBlob(p.thumb),
      })),
    ),
  };
}

export function backupFileName(date: string): string {
  return `diario-comidas-copia_${date}.json`;
}

// ─── Importar ────────────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const hasStr = (o: Record<string, unknown>, k: string) => typeof o[k] === 'string';
const hasNum = (o: Record<string, unknown>, k: string) => typeof o[k] === 'number';

function validRecords<T>(list: unknown, check: (o: Record<string, unknown>) => boolean): T[] {
  if (!Array.isArray(list)) throw new Error('El archivo no es una copia válida.');
  return list.filter((o): o is T => isObj(o) && check(o));
}

/** Valida la estructura del archivo; descarta registros mal formados. */
export function parseBackup(json: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('El archivo no es una copia válida.');
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) {
    throw new Error('El archivo no es una copia de Diario de comidas.');
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new Error('Esta copia es de una versión más nueva de la app. Actualízala primero.');
  }
  const isBlob = (v: unknown) => isObj(v) && hasStr(v, 'type') && hasStr(v, 'data');
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: String(raw.exportedAt ?? ''),
    slots: validRecords<MealSlot>(
      raw.slots,
      (o) => hasStr(o, 'id') && hasStr(o, 'name') && hasStr(o, 'time') && hasNum(o, 'updatedAt'),
    ),
    entries: validRecords<MealEntry>(
      raw.entries,
      (o) =>
        hasStr(o, 'id') &&
        hasStr(o, 'date') &&
        hasStr(o, 'slotId') &&
        hasStr(o, 'description') &&
        hasNum(o, 'updatedAt'),
    ),
    dayLogs: validRecords<DayLog>(raw.dayLogs, (o) => hasStr(o, 'date') && hasNum(o, 'updatedAt')),
    settings:
      isObj(raw.settings) && hasNum(raw.settings, 'updatedAt')
        ? (raw.settings as unknown as Settings)
        : null,
    photos: validRecords<BackupPhoto>(
      raw.photos,
      (o) => hasStr(o, 'id') && hasNum(o, 'updatedAt') && isBlob(o.blob) && isBlob(o.thumb),
    ),
  };
}

export interface ImportResult {
  imported: number;
  skipped: number;
}

/**
 * Fusiona la copia con los datos actuales: para cada registro gana la versión
 * modificada más recientemente, así importar dos veces no duplica nada.
 */
export async function importBackup(db: DietDB, backup: Backup): Promise<ImportResult> {
  let imported = 0;
  let skipped = 0;

  const merge = async <T extends { updatedAt: number }, K extends string>(
    // biome-ignore lint/suspicious/noExplicitAny: tablas de Dexie heterogéneas
    table: any,
    rows: T[],
    key: (r: T) => K,
  ) => {
    if (!rows.length) return;
    const existing: (T | undefined)[] = await table.bulkGet(rows.map(key));
    const newer = rows.filter((r, i) => {
      const cur = existing[i];
      return !cur || r.updatedAt > cur.updatedAt;
    });
    if (newer.length) await table.bulkPut(newer);
    imported += newer.length;
    skipped += rows.length - newer.length;
  };

  await db.transaction(
    'rw',
    [db.slots, db.entries, db.dayLogs, db.photos, db.settings, db.account],
    async () => {
      // En un dispositivo recién instalado (sin registros), las comidas por defecto
      // se sustituyen por las de la copia para no duplicarlas.
      // Con sincronización activa no se borra nada (ya estaría en el servidor).
      if (
        backup.slots.length &&
        (await db.entries.count()) === 0 &&
        !(await db.account.get('me'))
      ) {
        const keep = new Set(backup.slots.map((s) => s.id));
        const local = await db.slots.toArray();
        await db.slots.bulkDelete(local.filter((s) => !keep.has(s.id)).map((s) => s.id));
      }
      await merge(db.slots, backup.slots, (r) => r.id);

      // Una comida y día solo puede tener un registro: si dos dispositivos registraron
      // el mismo hueco con ids distintos, gana el más reciente.
      const entries: MealEntry[] = [];
      for (const e of backup.entries) {
        const clash = await db.entries.where({ date: e.date, slotId: e.slotId }).first();
        if (clash && clash.id !== e.id) {
          if (e.updatedAt > clash.updatedAt) await db.entries.delete(clash.id);
          else {
            skipped++;
            continue;
          }
        }
        entries.push(e);
      }
      await merge(db.entries, entries, (r) => r.id);
      await merge(db.dayLogs, backup.dayLogs, (r) => r.date);
      const photos: Photo[] = backup.photos.map((p) => ({
        id: p.id,
        updatedAt: p.updatedAt,
        deleted: p.deleted,
        blob: decodeBlob(p.blob),
        thumb: decodeBlob(p.thumb),
      }));
      await merge(db.photos, photos, (r) => r.id);
      if (backup.settings) {
        await merge(db.settings, [{ id: 'app' as const, ...backup.settings }], (r) => r.id);
      }
    },
  );

  return { imported, skipped };
}
