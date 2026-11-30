import { buf, concatBytes, fromUtf8, randomBytes, utf8 } from './encoding';
import { DecryptError } from './errors';
import { pad, unpad } from './padding';

/**
 * Sobre cifrado: `[versión:1][iv:12][texto cifrado + etiqueta GCM:16]`.
 *
 * - AES-256-GCM con IV aleatorio de 96 bits por mensaje.
 * - El contexto (AAD) ata el sobre a su identificador: el servidor no puede
 *   intercambiar el contenido de dos registros sin que el descifrado falle.
 */
export const ENVELOPE_VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = 1 + IV_LEN;

export async function seal(
  key: CryptoKey,
  plaintext: Uint8Array,
  context: string,
): Promise<Uint8Array> {
  const iv = randomBytes(IV_LEN);
  const version = new Uint8Array([ENVELOPE_VERSION]);
  const ct = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: buf(iv),
      additionalData: buf(concatBytes(version, utf8(context))),
      tagLength: 128,
    },
    key,
    buf(plaintext),
  );
  return concatBytes(version, iv, new Uint8Array(ct));
}

export async function open(
  key: CryptoKey,
  envelope: Uint8Array,
  context: string,
): Promise<Uint8Array> {
  if (envelope.length < HEADER_LEN + TAG_LEN || envelope[0] !== ENVELOPE_VERSION) {
    throw new DecryptError('Formato de datos cifrados no reconocido');
  }
  const version = envelope.subarray(0, 1);
  const iv = envelope.subarray(1, HEADER_LEN);
  try {
    const pt = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: buf(iv),
        additionalData: buf(concatBytes(version, utf8(context))),
        tagLength: 128,
      },
      key,
      buf(envelope.subarray(HEADER_LEN)),
    );
    return new Uint8Array(pt);
  } catch {
    throw new DecryptError();
  }
}

// ─── Registros (JSON) ─────────────────────────────────────────────────────────

const recordContext = (id: string) => `diet-tracker/record/v1|${id}`;

/**
 * Cifra un registro de la app. El tipo y los datos van dentro del sobre; el
 * tamaño se rellena con Padmé para no revelar la longitud del contenido.
 */
export async function sealRecord(dek: CryptoKey, id: string, value: unknown): Promise<Uint8Array> {
  return seal(dek, pad(utf8(JSON.stringify(value))), recordContext(id));
}

export async function openRecord<T = unknown>(
  dek: CryptoKey,
  id: string,
  envelope: Uint8Array,
): Promise<T> {
  const padded = await open(dek, envelope, recordContext(id));
  try {
    return JSON.parse(fromUtf8(unpad(padded))) as T;
  } catch {
    throw new DecryptError('Registro descifrado con formato no válido');
  }
}

// ─── Binarios (fotos) ─────────────────────────────────────────────────────────

export type BlobVariant = 'full' | 'thumb';
const blobContext = (id: string, variant: BlobVariant) => `diet-tracker/blob/v1|${id}|${variant}`;

/** Cifra una foto. Se rellena (mínimo 1 KiB) para no revelar su tamaño exacto. */
export async function sealBlob(
  dek: CryptoKey,
  id: string,
  variant: BlobVariant,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  return seal(dek, pad(bytes, 1024), blobContext(id, variant));
}

export async function openBlob(
  dek: CryptoKey,
  id: string,
  variant: BlobVariant,
  envelope: Uint8Array,
): Promise<Uint8Array> {
  const padded = await open(dek, envelope, blobContext(id, variant));
  try {
    return unpad(padded);
  } catch {
    throw new DecryptError('Foto descifrada con formato no válido');
  }
}
