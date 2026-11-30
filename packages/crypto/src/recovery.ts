import { concatBytes } from './encoding';
import { InvalidRecoveryKeyError } from './errors';

/**
 * Clave de recuperación: 32 bytes aleatorios + 2 bytes de comprobación (SHA-256),
 * en Base32 de Crockford agrupado de 5 en 5 (55 caracteres, 11 grupos).
 * Crockford evita caracteres ambiguos y tolera confusiones O/0 e I/L/1.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_SECRET_LEN = 32;
const CHECK_LEN = 2;

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string, byteLen: number): Uint8Array {
  const out = new Uint8Array(byteLen);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new InvalidRecoveryKeyError('La clave contiene caracteres no válidos');
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      if (i < byteLen) out[i++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  if (i !== byteLen) throw new InvalidRecoveryKeyError('La clave está incompleta');
  return out;
}

async function checksum(secret: Uint8Array): Promise<Uint8Array> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', secret.slice().buffer));
  return h.slice(0, CHECK_LEN);
}

const ENCODED_LEN = Math.ceil(((RECOVERY_SECRET_LEN + CHECK_LEN) * 8) / 5);

/** "ABCDE-FGHJK-…" */
export async function formatRecoveryKey(secret: Uint8Array): Promise<string> {
  if (secret.length !== RECOVERY_SECRET_LEN)
    throw new RangeError('Secreto de recuperación no válido');
  const encoded = base32Encode(concatBytes(secret, await checksum(secret)));
  return encoded.match(/.{1,5}/g)?.join('-') ?? encoded;
}

/** Acepta minúsculas, espacios, guiones y confusiones O→0, I/L→1. Comprueba la suma de control. */
export async function parseRecoveryKey(input: string): Promise<Uint8Array> {
  const clean = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== ENCODED_LEN) {
    throw new InvalidRecoveryKeyError(
      `La clave debe tener ${ENCODED_LEN} caracteres (tiene ${clean.length})`,
    );
  }
  const bytes = base32Decode(clean, RECOVERY_SECRET_LEN + CHECK_LEN);
  const secret = bytes.slice(0, RECOVERY_SECRET_LEN);
  const expected = await checksum(secret);
  if (
    expected[0] !== bytes[RECOVERY_SECRET_LEN] ||
    expected[1] !== bytes[RECOVERY_SECRET_LEN + 1]
  ) {
    throw new InvalidRecoveryKeyError('La clave tiene algún carácter mal escrito');
  }
  return secret;
}
