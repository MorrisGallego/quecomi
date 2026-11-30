import {
  type KdfParamsWire,
  type KeyBundleWire,
  normalizeUsername,
  USERNAME_RE,
} from '@diet/shared';

/** Error de validación que se devuelve como 400. */
export class BadRequest extends Error {}

type Obj = Record<string, unknown>;

export function obj(v: unknown): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw new BadRequest('Cuerpo no válido');
  return v as Obj;
}

const B64URL = /^[A-Za-z0-9_-]+$/;

export function b64(v: unknown, field: string, { min = 1, max = 4096 } = {}): string {
  if (typeof v !== 'string' || !B64URL.test(v) || v.length < min || v.length > max) {
    throw new BadRequest(`Campo no válido: ${field}`);
  }
  return v;
}

/** Credencial derivada de 32 bytes en base64url (43 caracteres). */
export const key32 = (v: unknown, field: string) => b64(v, field, { min: 43, max: 43 });

export function username(v: unknown): string {
  if (typeof v !== 'string') throw new BadRequest('Usuario no válido');
  const u = normalizeUsername(v);
  if (!USERNAME_RE.test(u)) {
    throw new BadRequest('El usuario debe tener entre 3 y 32 caracteres: letras, números, . _ -');
  }
  return u;
}

export function kdf(v: unknown): KdfParamsWire {
  const o = obj(v);
  const ok =
    o.alg === 'argon2id' &&
    Number.isInteger(o.m) &&
    Number.isInteger(o.t) &&
    Number.isInteger(o.p) &&
    (o.m as number) >= 8 * 1024 &&
    (o.m as number) <= 1024 * 1024 &&
    (o.t as number) >= 1 &&
    (o.t as number) <= 20 &&
    (o.p as number) >= 1 &&
    (o.p as number) <= 8;
  if (!ok) throw new BadRequest('Parámetros de derivación no válidos');
  return { alg: 'argon2id', m: o.m as number, t: o.t as number, p: o.p as number };
}

export function bundle(v: unknown): KeyBundleWire {
  const o = obj(v);
  return {
    kdf: kdf(o.kdf),
    salt: b64(o.salt, 'salt', { min: 22, max: 64 }),
    wrappedDek: b64(o.wrappedDek, 'wrappedDek', { min: 40, max: 200 }),
    wrappedDekRecovery: b64(o.wrappedDekRecovery, 'wrappedDekRecovery', { min: 40, max: 200 }),
  };
}
