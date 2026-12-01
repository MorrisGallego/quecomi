import { type BlobVariant, type DataKeys, opaqueId, openBlob, sealBlob } from '@diet/crypto';
import {
  DEFAULT_SLOTS,
  LIMITS,
  type MealEntry,
  type MealSlot,
  toLocalDate,
  uuidv7,
} from '@diet/shared';
import { type AccountRow, type DietDB, markRemoteTransaction, type Photo } from '../db/db';
import type { Api } from './api';
import { blobName, clean, decodeRecord, encodeRecord, type Payload, type PhotoMeta } from './codec';

export interface SyncResult {
  pulled: number;
  pushed: number;
}

type Session = Pick<AccountRow, 'token'> & DataKeys;

/**
 * Una pasada de sincronización: primero baja los cambios del servidor (y los
 * fusiona por "gana el más reciente"), después sube lo pendiente.
 */
export async function syncOnce(db: DietDB, api: Api, session: Session): Promise<SyncResult> {
  const pulled = await pullAll(db, api, session);
  await mergeDuplicateSlots(db);
  const pushed = await pushAll(db, api, session);
  await db.account.update('me', { lastSyncAt: Date.now() });
  return { pulled, pushed };
}

// ─── Bajada ───────────────────────────────────────────────────────────────────

/** Gana el registro modificado más tarde; a igualdad, el de mayor id (determinista en todos los dispositivos). */
const wins = (a: { updatedAt: number; id: string }, b: { updatedAt: number; id: string }) =>
  a.updatedAt > b.updatedAt || (a.updatedAt === b.updatedAt && a.id > b.id);

async function pullAll(db: DietDB, api: Api, s: Session): Promise<number> {
  let since = (await db.account.get('me'))?.lastRev ?? 0;
  let applied = 0;
  for (;;) {
    const page = await api.pull(s.token, since);
    const payloads = await Promise.all(page.records.map((r) => decodeRecord(s, r)));

    // Las fotos se descargan antes de abrir la transacción (no puede esperar a la red).
    const photoBlobs = new Map<string, { blob: Blob; thumb: Blob }>();
    for (const p of payloads) {
      if (p.k !== 'photo' || p.v.deleted) continue;
      const local = await db.photos.get(p.v.id);
      if (local && local.updatedAt >= p.v.updatedAt) continue;
      photoBlobs.set(p.v.id, await downloadPhoto(api, s, p.v));
    }

    await db.transaction(
      'rw',
      [db.slots, db.entries, db.photos, db.dayLogs, db.settings, db.account],
      async () => {
        markRemoteTransaction();
        for (const p of payloads) if (await apply(db, p, photoBlobs)) applied++;
        await db.account.update('me', { lastRev: page.rev });
      },
    );
    since = page.rev;
    if (!page.more) break;
  }
  await ensureSlots(db);
  return applied;
}

async function downloadPhoto(api: Api, s: Session, meta: PhotoMeta) {
  const get = async (variant: BlobVariant, type: string) => {
    const id = await opaqueId(s.idKey, blobName(meta.id, variant));
    const env = await api.getBlob(s.token, id);
    // El otro dispositivo sube las fotos antes que sus metadatos; si falta, se reintenta luego.
    if (!env) throw new Error('Una foto todavía no está disponible en el servidor');
    return new Blob([(await openBlob(s.dek, id, variant, env)) as BlobPart], { type });
  };
  const [blob, thumb] = await Promise.all([get('full', meta.type), get('thumb', meta.thumbType)]);
  return { blob, thumb };
}

/** Aplica un registro recibido. Devuelve true si cambió algo localmente. */
async function apply(
  db: DietDB,
  p: Payload,
  photoBlobs: Map<string, { blob: Blob; thumb: Blob }>,
): Promise<boolean> {
  switch (p.k) {
    case 'slot': {
      const local = await db.slots.get(p.v.id);
      if (local && !wins(p.v, local)) return false;
      await db.slots.put({ ...p.v, _dirty: 0 });
      return true;
    }
    case 'entry':
      return applyEntry(db, p.v);
    case 'day': {
      const local = await db.dayLogs.get(p.v.date);
      if (local && local.updatedAt >= p.v.updatedAt) return false;
      await db.dayLogs.put({ ...p.v, _dirty: 0 });
      return true;
    }
    case 'settings': {
      const local = await db.settings.get('app');
      if (local && local.updatedAt >= p.v.updatedAt) return false;
      await db.settings.put({ ...p.v, id: 'app', _dirty: 0 });
      return true;
    }
    case 'photo': {
      const local = await db.photos.get(p.v.id);
      if (local && local.updatedAt >= p.v.updatedAt) return false;
      const empty = new Blob([]);
      const bytes = p.v.deleted ? { blob: empty, thumb: empty } : photoBlobs.get(p.v.id);
      if (!bytes) return false;
      const photo: Photo = { id: p.v.id, updatedAt: p.v.updatedAt, deleted: p.v.deleted, ...bytes };
      await db.photos.put({ ...photo, _dirty: 0 });
      return true;
    }
  }
}

async function applyEntry(db: DietDB, v: MealEntry): Promise<boolean> {
  const local = await db.entries.get(v.id);
  if (local) {
    if (!wins(v, local)) return false;
  } else {
    // Mismo hueco (día + comida) registrado en dos dispositivos con ids distintos.
    const clash = await db.entries.where({ date: v.date, slotId: v.slotId }).first();
    if (clash) {
      if (!wins(v, clash)) return false;
      await db.entries.delete(clash.id);
    }
  }
  await db.entries.put({ ...v, _dirty: 0 });
  return true;
}

/** Si tras sincronizar no hay ninguna comida configurada, se recrean las de por defecto. */
async function ensureSlots(db: DietDB) {
  if ((await db.slots.count()) > 0) return;
  const now = Date.now();
  await db.slots.bulkAdd(
    DEFAULT_SLOTS.map(
      (s, i): MealSlot => ({
        id: uuidv7(now + i),
        name: s.name,
        time: s.time,
        reminderEnabled: true,
        updatedAt: now,
      }),
    ),
  );
}

// ─── Fusión de comidas duplicadas ─────────────────────────────────────────────

/** Fecha que retira una franja para siempre (anterior a cualquier registro). */
export const RETIRED = '1970-01-01';

const slotKey = (s: Pick<MealSlot, 'name'>) => s.name.trim().toLocaleLowerCase('es');

/**
 * Si dos dispositivos se usaron antes de enlazarlos, cada uno tiene sus propias
 * comidas con ids distintos ("Desayuno" ×2). Como la app no permite dos comidas
 * vigentes con el mismo nombre, se fusionan: se queda la de menor id (la misma en
 * todos los dispositivos) y sus registros se mueven a ella. Si las dos tenían
 * registro el mismo día, gana el más reciente y el otro queda borrado.
 */
export async function mergeDuplicateSlots(db: DietDB): Promise<number> {
  return db.transaction('rw', db.slots, db.entries, async () => {
    // Solo las vigentes: una comida quitada y vuelta a crear con el mismo nombre es legítima.
    const today = toLocalDate(new Date());
    const current = (await db.slots.toArray()).filter(
      (s) => !s.activeUntil || s.activeUntil > today,
    );
    const groups = new Map<string, MealSlot[]>();
    for (const s of current) groups.set(slotKey(s), [...(groups.get(slotKey(s)) ?? []), s]);

    let merged = 0;
    const now = Date.now();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => (a.id < b.id ? -1 : 1));
      const [keep, ...dups] = group as [MealSlot, ...MealSlot[]];
      for (const dup of dups) {
        const moved = await db.entries.filter((e) => e.slotId === dup.id).toArray();
        for (const e of moved) {
          if (e.deleted) continue;
          const target = await db.entries.where({ date: e.date, slotId: keep.id }).first();
          if (!target) {
            await db.entries.update(e.id, { slotId: keep.id, updatedAt: now });
            continue;
          }
          // Hueco ocupado: el contenido ganador se queda en el registro de la comida conservada.
          if (target.deleted || wins(e, target)) {
            await db.entries.update(target.id, {
              description: e.description,
              photoId: e.photoId,
              ateOut: e.ateOut,
              deleted: false,
              createdAt: Math.min(e.createdAt, target.createdAt),
              updatedAt: now,
            });
          }
          await db.entries.update(e.id, {
            deleted: true,
            description: '',
            photoId: undefined,
            ateOut: undefined,
            updatedAt: now,
          });
        }
        await db.slots.update(dup.id, {
          activeFrom: RETIRED,
          activeUntil: RETIRED,
          updatedAt: now,
        });
        merged++;
      }
    }
    return merged;
  });
}

// ─── Subida ───────────────────────────────────────────────────────────────────

interface Pending {
  payload: Payload;
  /** Para marcar como subido solo si no ha cambiado mientras tanto. */
  table: 'slots' | 'entries' | 'photos' | 'dayLogs' | 'settings';
  key: string;
  updatedAt: number;
}

async function collectDirty(db: DietDB): Promise<{ pending: Pending[]; photos: Photo[] }> {
  const [slots, entries, photos, days, settings] = await Promise.all([
    db.slots.where('_dirty').equals(1).toArray(),
    db.entries.where('_dirty').equals(1).toArray(),
    db.photos.where('_dirty').equals(1).toArray(),
    db.dayLogs.where('_dirty').equals(1).toArray(),
    db.settings.where('_dirty').equals(1).toArray(),
  ]);
  const pending: Pending[] = [
    ...settings.map((r) => ({
      payload: { k: 'settings', v: clean(r, 'id') } as Payload,
      table: 'settings' as const,
      key: r.id,
      updatedAt: r.updatedAt,
    })),
    ...slots.map((r) => ({
      payload: { k: 'slot', v: clean(r) } as Payload,
      table: 'slots' as const,
      key: r.id,
      updatedAt: r.updatedAt,
    })),
    ...photos.map((r) => ({
      payload: {
        k: 'photo',
        v: {
          id: r.id,
          updatedAt: r.updatedAt,
          deleted: r.deleted,
          type: r.blob.type,
          thumbType: r.thumb.type,
        },
      } as Payload,
      table: 'photos' as const,
      key: r.id,
      updatedAt: r.updatedAt,
    })),
    ...entries.map((r) => ({
      payload: { k: 'entry', v: clean(r) } as Payload,
      table: 'entries' as const,
      key: r.id,
      updatedAt: r.updatedAt,
    })),
    ...days.map((r) => ({
      payload: { k: 'day', v: clean(r) } as Payload,
      table: 'dayLogs' as const,
      key: r.date,
      updatedAt: r.updatedAt,
    })),
  ];
  return { pending, photos };
}

async function pushAll(db: DietDB, api: Api, s: Session): Promise<number> {
  const { pending, photos } = await collectDirty(db);
  if (!pending.length) return 0;

  // Fotos primero: los metadatos solo se suben cuando sus binarios ya están en el servidor.
  for (const photo of photos) {
    for (const variant of ['thumb', 'full'] as const) {
      const id = await opaqueId(s.idKey, blobName(photo.id, variant));
      if (photo.deleted) {
        await api.deleteBlob(s.token, id);
      } else {
        const bytes = new Uint8Array(
          await (variant === 'full' ? photo.blob : photo.thumb).arrayBuffer(),
        );
        await api.putBlob(s.token, id, await sealBlob(s.dek, id, variant, bytes));
      }
    }
  }

  for (let i = 0; i < pending.length; i += LIMITS.maxPushRecords) {
    const chunk = pending.slice(i, i + LIMITS.maxPushRecords);
    const records = await Promise.all(chunk.map((p) => encodeRecord(s, p.payload)));
    await api.push(s.token, { records });
    await db.transaction(
      'rw',
      [db.slots, db.entries, db.photos, db.dayLogs, db.settings],
      async () => {
        markRemoteTransaction();
        for (const p of chunk) {
          const table = db.table<{ updatedAt: number; _dirty?: 0 | 1 }, string>(p.table);
          const cur = await table.get(p.key);
          if (cur && cur.updatedAt === p.updatedAt) await table.update(p.key, { _dirty: 0 });
        }
      },
    );
  }
  return pending.length;
}
