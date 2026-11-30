import { buf, fromBase64Url, randomBytes, toBase64Url, utf8, wipe } from './encoding';
import { open, seal } from './envelope';
import { DecryptError, InvalidRecoveryKeyError, WrongPasswordError } from './errors';
import {
  DEFAULT_KDF,
  deriveMasterKey,
  hkdfAesKey,
  hkdfBytes,
  INFO,
  type KdfParams,
  newSalt,
} from './kdf';
import { formatRecoveryKey, parseRecoveryKey, RECOVERY_SECRET_LEN } from './recovery';

/*
 * Esquema de claves (zero-knowledge):
 *
 *   contraseña ─Argon2id(sal)→ maestra ─HKDF("auth")→ authKey      → servidor (que guarda SHA-256(authKey))
 *                                      └HKDF("kek")─→ KEK           → nunca sale del dispositivo
 *   recuperación (32 B) ─HKDF("recovery-auth")→ recoveryAuthKey     → servidor (hash)
 *                       └HKDF("recovery-kek")─→ KEK de recuperación
 *   DEK (32 B aleatorios) cifrada con cada KEK → wrappedDek / wrappedDekRecovery → servidor
 *   DEK ─HKDF("record-id")→ idKey (HMAC): identificadores opacos para el servidor
 *
 * El servidor solo recibe sal, parámetros, authKeys y DEK envueltas: sin la
 * contraseña o la clave de recuperación no puede obtener la DEK.
 */

const DEK_LEN = 32;
const DEK_CONTEXT = 'diet-tracker/dek/v1';

/** Lo que se guarda en el servidor (y localmente) para poder desbloquear. Todo es público para el servidor. */
export interface KeyBundle {
  kdf: KdfParams;
  /** Sal de Argon2id, base64url. */
  salt: string;
  /** DEK cifrada con la KEK de la contraseña, base64url. */
  wrappedDek: string;
  /** DEK cifrada con la KEK de recuperación, base64url. */
  wrappedDekRecovery: string;
}

/** Credenciales para el servidor (base64url). El servidor guarda solo un hash de cada una. */
export interface AuthKeys {
  authKey: string;
  recoveryAuthKey: string;
}

export interface NewAccount {
  bundle: KeyBundle;
  auth: AuthKeys;
  /** Clave de recuperación para mostrar UNA vez a la persona. */
  recoveryKey: string;
  /** DEK lista para usar (no exportable). */
  dek: CryptoKey;
  /** Clave HMAC para identificadores opacos (no exportable). */
  idKey: CryptoKey;
}

/** Claves de datos en memoria (o guardadas como CryptoKey no exportables). */
export interface DataKeys {
  dek: CryptoKey;
  idKey: CryptoKey;
}

interface Options {
  kdf?: KdfParams;
  /** Solo para tests: permite parámetros Argon2 bajos. */
  allowWeakKdf?: boolean;
}

/** Deriva la DEK (AES-GCM) y la idKey (HMAC) a partir de los bytes de la DEK. */
export async function dataKeys(raw: Uint8Array): Promise<DataKeys> {
  const base = await crypto.subtle.importKey('raw', buf(raw), 'HKDF', false, ['deriveKey']);
  const [dek, idKey] = await Promise.all([
    importDek(raw),
    crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new ArrayBuffer(0), info: buf(utf8(INFO.recordId)) },
      base,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign'],
    ),
  ]);
  return { dek, idKey };
}

/** Importa los bytes de la DEK como clave AES-GCM. Por defecto no exportable. */
export async function importDek(raw: Uint8Array, extractable = false): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', buf(raw), { name: 'AES-GCM', length: 256 }, extractable, [
    'encrypt',
    'decrypt',
  ]);
}

async function passwordKeys(password: string, salt: Uint8Array, kdf: KdfParams, opts: Options) {
  const master = await deriveMasterKey(password, salt, kdf, { allowWeak: opts.allowWeakKdf });
  try {
    const [authKey, kek] = await Promise.all([
      hkdfBytes(master, INFO.auth),
      hkdfAesKey(master, INFO.kek),
    ]);
    return { authKey, kek };
  } finally {
    wipe(master);
  }
}

async function recoveryKeys(secret: Uint8Array) {
  const [recoveryAuthKey, kek] = await Promise.all([
    hkdfBytes(secret, INFO.recoveryAuth),
    hkdfAesKey(secret, INFO.recoveryKek),
  ]);
  return { recoveryAuthKey, kek };
}

/** Crea las claves de una cuenta nueva a partir de la contraseña elegida. */
export async function createAccount(password: string, opts: Options = {}): Promise<NewAccount> {
  if (!password) throw new RangeError('La contraseña no puede estar vacía');
  const kdf = opts.kdf ?? DEFAULT_KDF;
  const salt = newSalt();
  const dekRaw = randomBytes(DEK_LEN);
  const recoverySecret = randomBytes(RECOVERY_SECRET_LEN);
  try {
    const [pw, rec] = await Promise.all([
      passwordKeys(password, salt, kdf, opts),
      recoveryKeys(recoverySecret),
    ]);
    const [wrappedDek, wrappedDekRecovery, keys, recoveryKey] = await Promise.all([
      seal(pw.kek, dekRaw, DEK_CONTEXT),
      seal(rec.kek, dekRaw, DEK_CONTEXT),
      dataKeys(dekRaw),
      formatRecoveryKey(recoverySecret),
    ]);
    return {
      bundle: {
        kdf,
        salt: toBase64Url(salt),
        wrappedDek: toBase64Url(wrappedDek),
        wrappedDekRecovery: toBase64Url(wrappedDekRecovery),
      },
      auth: { authKey: toBase64Url(pw.authKey), recoveryAuthKey: toBase64Url(rec.recoveryAuthKey) },
      recoveryKey,
      ...keys,
    };
  } finally {
    wipe(dekRaw);
    wipe(recoverySecret);
  }
}

/**
 * Clave de autenticación para iniciar sesión (paso previo a tener el bundle).
 * El servidor devuelve sal y parámetros con `prelogin`.
 */
export async function deriveAuthKey(
  password: string,
  kdf: KdfParams,
  salt: string,
  opts: Options = {},
): Promise<string> {
  const { authKey } = await passwordKeys(password, fromBase64Url(salt), kdf, opts);
  return toBase64Url(authKey);
}

async function unwrapRaw(kek: CryptoKey, wrapped: string): Promise<Uint8Array> {
  return open(kek, fromBase64Url(wrapped), DEK_CONTEXT);
}

/** Abre la DEK con la contraseña. Lanza `WrongPasswordError` si no coincide. */
export async function unlockWithPassword(
  password: string,
  bundle: KeyBundle,
  opts: Options = {},
): Promise<DataKeys & { authKey: string }> {
  const { authKey, kek } = await passwordKeys(
    password,
    fromBase64Url(bundle.salt),
    bundle.kdf,
    opts,
  );
  let raw: Uint8Array;
  try {
    raw = await unwrapRaw(kek, bundle.wrappedDek);
  } catch (err) {
    if (err instanceof DecryptError) throw new WrongPasswordError();
    throw err;
  }
  try {
    return { ...(await dataKeys(raw)), authKey: toBase64Url(authKey) };
  } finally {
    wipe(raw);
  }
}

/** Credencial de recuperación para el servidor a partir de la clave escrita por la persona. */
export async function deriveRecoveryAuthKey(recoveryKey: string): Promise<string> {
  const secret = await parseRecoveryKey(recoveryKey);
  try {
    return toBase64Url((await recoveryKeys(secret)).recoveryAuthKey);
  } finally {
    wipe(secret);
  }
}

/**
 * Cambia la contraseña: vuelve a envolver la misma DEK con una sal nueva.
 * Los datos cifrados no cambian. Devuelve el bundle y la authKey nuevos.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
  bundle: KeyBundle,
  opts: Options = {},
): Promise<{ bundle: KeyBundle; authKey: string }> {
  const old = await passwordKeys(currentPassword, fromBase64Url(bundle.salt), bundle.kdf, opts);
  let raw: Uint8Array;
  try {
    raw = await unwrapRaw(old.kek, bundle.wrappedDek);
  } catch (err) {
    if (err instanceof DecryptError) throw new WrongPasswordError();
    throw err;
  }
  return rewrapWithPassword(raw, newPassword, bundle, opts);
}

/**
 * Restablece la contraseña con la clave de recuperación (contraseña olvidada).
 * La clave de recuperación sigue siendo válida después.
 */
export async function resetPasswordWithRecovery(
  recoveryKey: string,
  newPassword: string,
  bundle: KeyBundle,
  opts: Options = {},
): Promise<DataKeys & { bundle: KeyBundle; authKey: string }> {
  const secret = await parseRecoveryKey(recoveryKey);
  let raw: Uint8Array;
  try {
    const { kek } = await recoveryKeys(secret);
    raw = await unwrapRaw(kek, bundle.wrappedDekRecovery);
  } catch (err) {
    if (err instanceof DecryptError) {
      throw new InvalidRecoveryKeyError('Esta clave de recuperación no corresponde a la cuenta');
    }
    throw err;
  } finally {
    wipe(secret);
  }
  const keys = await dataKeys(raw);
  const next = await rewrapWithPassword(raw, newPassword, bundle, opts);
  return { ...next, ...keys };
}

async function rewrapWithPassword(
  raw: Uint8Array,
  newPassword: string,
  bundle: KeyBundle,
  opts: Options,
): Promise<{ bundle: KeyBundle; authKey: string }> {
  if (!newPassword) throw new RangeError('La contraseña no puede estar vacía');
  try {
    const kdf = opts.kdf ?? bundle.kdf;
    const salt = newSalt();
    const { authKey, kek } = await passwordKeys(newPassword, salt, kdf, opts);
    const wrappedDek = await seal(kek, raw, DEK_CONTEXT);
    return {
      bundle: { ...bundle, kdf, salt: toBase64Url(salt), wrappedDek: toBase64Url(wrappedDek) },
      authKey: toBase64Url(authKey),
    };
  } finally {
    wipe(raw);
  }
}

/** Identificador opaco para el servidor: HMAC-SHA256(idKey, nombre local), 128 bits en base64url. */
export async function opaqueId(idKey: CryptoKey, name: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', idKey, buf(utf8(name)));
  return toBase64Url(new Uint8Array(mac).subarray(0, 16));
}
