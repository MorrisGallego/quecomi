import { fromBase64Url, toBase64Url, wipe } from './encoding';
import { open, seal } from './envelope';
import { DecryptError, WrongPasswordError } from './errors';
import { DEFAULT_KDF, deriveMasterKey, hkdfAesKey, INFO, type KdfParams, newSalt } from './kdf';
import { pad, unpad } from './padding';

/**
 * Datos cifrados con una contraseña, autocontenidos (p. ej. la copia de seguridad).
 * Incluye todo lo necesario para descifrar salvo la contraseña.
 */
export interface PasswordSealed {
  kdf: KdfParams;
  salt: string;
  /** Sobre AES-GCM en base64url. */
  data: string;
}

const CONTEXT = 'diet-tracker/sealed/v1';

async function keyFor(password: string, salt: Uint8Array, kdf: KdfParams, allowWeak?: boolean) {
  const master = await deriveMasterKey(password, salt, kdf, { allowWeak });
  try {
    return await hkdfAesKey(master, INFO.backup);
  } finally {
    wipe(master);
  }
}

export async function sealWithPassword(
  password: string,
  bytes: Uint8Array,
  opts: { kdf?: KdfParams; allowWeakKdf?: boolean } = {},
): Promise<PasswordSealed> {
  if (!password) throw new RangeError('La contraseña no puede estar vacía');
  const kdf = opts.kdf ?? DEFAULT_KDF;
  const salt = newSalt();
  const key = await keyFor(password, salt, kdf, opts.allowWeakKdf);
  const data = await seal(key, pad(bytes, 1024), CONTEXT);
  return { kdf, salt: toBase64Url(salt), data: toBase64Url(data) };
}

export async function openWithPassword(
  password: string,
  sealed: PasswordSealed,
  opts: { allowWeakKdf?: boolean } = {},
): Promise<Uint8Array> {
  const key = await keyFor(password, fromBase64Url(sealed.salt), sealed.kdf, opts.allowWeakKdf);
  try {
    return unpad(await open(key, fromBase64Url(sealed.data), CONTEXT));
  } catch (err) {
    if (err instanceof DecryptError) throw new WrongPasswordError();
    throw err;
  }
}
