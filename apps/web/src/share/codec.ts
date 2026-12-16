import { fromBase64Url, open, seal, toBase64Url } from '@diet/crypto';
import type { Report } from '../lib/report';

/**
 * Copia para compartir: el informe (mismos datos que el PDF) y sus fotos, en un
 * único bloque cifrado con AES-256-GCM y una clave aleatoria de un solo uso.
 *
 * Texto plano: `[longitud de la cabecera JSON:4][cabecera JSON][fotos…]`; la
 * cabecera indica dónde empieza y acaba cada foto, así no hace falta base64.
 */
const FORMAT = 'diet-tracker-share';
const VERSION = 1;
const CONTEXT = 'diet-tracker/share/v1';

interface Header {
  format: typeof FORMAT;
  version: typeof VERSION;
  createdAt: number;
  report: Report;
  photos: { id: string; type: string; offset: number; length: number }[];
}

export interface SharedCopy {
  createdAt: number;
  report: Report;
  photos: Map<string, Blob>;
}

export class ShareFormatError extends Error {
  constructor(message = 'El enlace no es válido o está incompleto.') {
    super(message);
    this.name = 'ShareFormatError';
  }
}

const importKey = (raw: Uint8Array) =>
  crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);

/** Cifra la copia. Devuelve los bytes para el servidor y la clave para el enlace. */
export async function encodeShare(
  report: Report,
  photos: Map<string, Blob>,
  createdAt = Date.now(),
): Promise<{ bytes: Uint8Array; key: string }> {
  const parts: Uint8Array[] = [];
  const index: Header['photos'] = [];
  let offset = 0;
  for (const [id, blob] of photos) {
    const data = new Uint8Array(await blob.arrayBuffer());
    index.push({ id, type: blob.type, offset, length: data.length });
    parts.push(data);
    offset += data.length;
  }
  const header: Header = { format: FORMAT, version: VERSION, createdAt, report, photos: index };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const plain = new Uint8Array(4 + json.length + offset);
  new DataView(plain.buffer).setUint32(0, json.length);
  plain.set(json, 4);
  let at = 4 + json.length;
  for (const p of parts) {
    plain.set(p, at);
    at += p.length;
  }

  const raw = crypto.getRandomValues(new Uint8Array(32));
  const bytes = await seal(await importKey(raw), plain, CONTEXT);
  return { bytes, key: toBase64Url(raw) };
}

/** Descifra una copia; lanza `ShareFormatError` si la clave no corresponde o está dañada. */
export async function decodeShare(bytes: Uint8Array, key: string): Promise<SharedCopy> {
  let plain: Uint8Array;
  try {
    const raw = fromBase64Url(key);
    if (raw.length !== 32) throw new Error();
    plain = await open(await importKey(raw), bytes, CONTEXT);
  } catch {
    throw new ShareFormatError();
  }
  if (plain.length < 4) throw new ShareFormatError();
  const len = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
  let header: Header;
  try {
    header = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + len)));
  } catch {
    throw new ShareFormatError();
  }
  if (header.format !== FORMAT) throw new ShareFormatError();
  if (header.version !== VERSION) {
    throw new ShareFormatError('Este enlace es de una versión más nueva de la app.');
  }
  const body = plain.subarray(4 + len);
  const photos = new Map<string, Blob>();
  for (const p of header.photos) {
    photos.set(p.id, new Blob([body.slice(p.offset, p.offset + p.length)], { type: p.type }));
  }
  return { createdAt: header.createdAt, report: header.report, photos };
}

/** `https://…/compartido/<id>#<clave>`: el fragmento no llega nunca al servidor. */
export function shareUrl(id: string, key: string, origin = window.location.origin): string {
  return `${origin}/compartido/${id}#${key}`;
}
