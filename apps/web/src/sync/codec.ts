import {
  type BlobVariant,
  type DataKeys,
  fromBase64Url,
  opaqueId,
  openRecord,
  sealRecord,
  toBase64Url,
} from '@diet/crypto';
import type { DayLog, MealEntry, MealSlot, Settings, SyncRecordWire } from '@diet/shared';

/** Metadatos de una foto; los binarios viajan aparte como blobs cifrados. */
export interface PhotoMeta {
  id: string;
  updatedAt: number;
  deleted: boolean;
  type: string;
  thumbType: string;
}

/** Contenido de un registro sincronizado (va entero dentro del sobre cifrado). */
export type Payload =
  | { k: 'slot'; v: MealSlot }
  | { k: 'entry'; v: MealEntry }
  | { k: 'day'; v: DayLog }
  | { k: 'settings'; v: Settings }
  | { k: 'photo'; v: PhotoMeta };

export type Kind = Payload['k'];
const KINDS: ReadonlySet<string> = new Set<Kind>(['slot', 'entry', 'day', 'settings', 'photo']);

/** Nombre local estable de un registro; el servidor solo ve su HMAC. */
export function localName(p: Payload): string {
  switch (p.k) {
    case 'slot':
    case 'entry':
    case 'photo':
      return `${p.k}:${p.v.id}`;
    case 'day':
      return `day:${p.v.date}`;
    case 'settings':
      return 'settings:app';
  }
}

export const blobName = (photoId: string, variant: BlobVariant) => `blob:${photoId}:${variant}`;

/** Quita los campos locales (`_dirty`, `id` de ajustes) antes de cifrar. */
export function clean<T extends object>(row: T, ...drop: string[]): T {
  const out = { ...row } as Record<string, unknown>;
  delete out._dirty;
  for (const k of drop) delete out[k];
  return out as T;
}

export async function encodeRecord(
  keys: DataKeys,
  p: Payload,
): Promise<{ id: string; data: string }> {
  const id = await opaqueId(keys.idKey, localName(p));
  return { id, data: toBase64Url(await sealRecord(keys.dek, id, p)) };
}

export async function decodeRecord(keys: DataKeys, wire: SyncRecordWire): Promise<Payload> {
  const p = await openRecord<Payload>(keys.dek, wire.id, fromBase64Url(wire.data));
  if (!p || typeof p !== 'object' || !KINDS.has(p.k) || typeof p.v !== 'object' || !p.v) {
    throw new Error('Registro sincronizado con formato desconocido');
  }
  return p;
}
