import { argon2id } from 'hash-wasm';
import { buf, randomBytes, utf8 } from './encoding';

export interface KdfParams {
  alg: 'argon2id';
  /** Memoria en KiB. */
  m: number;
  /** Iteraciones. */
  t: number;
  /** Paralelismo. */
  p: number;
}

/**
 * Parámetros por defecto: 64 MiB, 3 pasadas. Por encima de la recomendación de
 * OWASP (19 MiB, 2 pasadas) y viable en un móvil (~1 s). Se guardan con la
 * cuenta para poder endurecerlos en el futuro.
 */
export const DEFAULT_KDF: KdfParams = { alg: 'argon2id', m: 64 * 1024, t: 3, p: 1 };

/** Límites para no aceptar parámetros absurdos que vengan del servidor. */
const LIMITS = { mMin: 8 * 1024, mMax: 1024 * 1024, tMin: 1, tMax: 20, pMax: 8 };

export function validateKdf(k: KdfParams, { allowWeak = false } = {}): void {
  const ok =
    k.alg === 'argon2id' &&
    Number.isInteger(k.m) &&
    Number.isInteger(k.t) &&
    Number.isInteger(k.p) &&
    k.m <= LIMITS.mMax &&
    k.t >= LIMITS.tMin &&
    k.t <= LIMITS.tMax &&
    k.p >= 1 &&
    k.p <= LIMITS.pMax &&
    (allowWeak || k.m >= LIMITS.mMin);
  if (!ok) throw new RangeError('Parámetros de derivación de clave no válidos');
}

export const SALT_LEN = 16;
export const newSalt = (): Uint8Array => randomBytes(SALT_LEN);

/** Normaliza la contraseña para que el mismo texto dé la misma clave en cualquier teclado. */
export const normalizePassword = (password: string): string => password.normalize('NFKC');

/** Argon2id(contraseña, sal) → clave maestra de 32 bytes. Nunca sale del dispositivo. */
export async function deriveMasterKey(
  password: string,
  salt: Uint8Array,
  params: KdfParams,
  opts?: { allowWeak?: boolean },
): Promise<Uint8Array> {
  validateKdf(params, opts);
  if (salt.length < SALT_LEN) throw new RangeError('Sal demasiado corta');
  return argon2id({
    password: utf8(normalizePassword(password)),
    salt,
    iterations: params.t,
    parallelism: params.p,
    memorySize: params.m,
    hashLength: 32,
    outputType: 'binary',
  });
}

// ─── HKDF: subclaves independientes a partir de una clave de 32 bytes ─────────

export const INFO = {
  auth: 'diet-tracker/auth/v1',
  kek: 'diet-tracker/kek/v1',
  recoveryAuth: 'diet-tracker/recovery-auth/v1',
  recoveryKek: 'diet-tracker/recovery-kek/v1',
  backup: 'diet-tracker/backup/v1',
  recordId: 'diet-tracker/record-id/v1',
} as const;

async function hkdfBase(ikm: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveBits', 'deriveKey']);
}

const hkdfParams = (info: string): HkdfParams => ({
  name: 'HKDF',
  hash: 'SHA-256',
  salt: new ArrayBuffer(0),
  info: buf(utf8(info)),
});

/** Bytes derivados (p. ej. la clave de autenticación que se envía al servidor). */
export async function hkdfBytes(ikm: Uint8Array, info: string, length = 32): Promise<Uint8Array> {
  const bits = await crypto.subtle.deriveBits(hkdfParams(info), await hkdfBase(ikm), length * 8);
  return new Uint8Array(bits);
}

/** Clave AES-256-GCM no exportable derivada con HKDF. */
export async function hkdfAesKey(ikm: Uint8Array, info: string): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    hkdfParams(info),
    await hkdfBase(ikm),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
