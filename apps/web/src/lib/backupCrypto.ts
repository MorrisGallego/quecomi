import {
  type KdfParams,
  openWithPassword,
  type PasswordSealed,
  sealWithPassword,
  validateKdf,
} from '@diet/crypto';

/** Copia de seguridad cifrada con contraseña (Argon2id + AES-256-GCM). */
export const ENCRYPTED_FORMAT = 'diet-tracker-backup-encrypted';
const ENCRYPTED_VERSION = 1;

export interface EncryptedBackupFile extends PasswordSealed {
  format: typeof ENCRYPTED_FORMAT;
  version: typeof ENCRYPTED_VERSION;
}

export const MIN_BACKUP_PASSWORD = 8;

interface CryptoOpts {
  kdf?: KdfParams;
  /** Solo para tests. */
  allowWeakKdf?: boolean;
}

export async function encryptBackupJson(
  json: string,
  password: string,
  opts: CryptoOpts = {},
): Promise<string> {
  if (password.length < MIN_BACKUP_PASSWORD) {
    throw new Error(`La contraseña debe tener al menos ${MIN_BACKUP_PASSWORD} caracteres.`);
  }
  const sealed = await sealWithPassword(password, new TextEncoder().encode(json), opts);
  const file: EncryptedBackupFile = {
    format: ENCRYPTED_FORMAT,
    version: ENCRYPTED_VERSION,
    ...sealed,
  };
  return JSON.stringify(file);
}

/** Devuelve el contenido cifrado si el texto es una copia cifrada; si no, `null`. */
export function parseEncryptedBackup(text: string): EncryptedBackupFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.format !== ENCRYPTED_FORMAT) return null;
  if (o.version !== ENCRYPTED_VERSION) {
    throw new Error('Esta copia es de una versión más nueva de la app. Actualízala primero.');
  }
  if (typeof o.salt !== 'string' || typeof o.data !== 'string' || typeof o.kdf !== 'object') {
    throw new Error('La copia cifrada está dañada.');
  }
  try {
    validateKdf(o.kdf as KdfParams, { allowWeak: true });
  } catch {
    throw new Error('La copia cifrada está dañada.');
  }
  return o as unknown as EncryptedBackupFile;
}

/** Descifra una copia; lanza `WrongPasswordError` si la contraseña no es la correcta. */
export async function decryptBackupJson(
  file: EncryptedBackupFile,
  password: string,
  opts: CryptoOpts = {},
): Promise<string> {
  const bytes = await openWithPassword(password, file, opts);
  return new TextDecoder().decode(bytes);
}
