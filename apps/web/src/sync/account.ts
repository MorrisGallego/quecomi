import {
  changePassword,
  createAccount,
  type DataKeys,
  deriveAuthKey,
  deriveRecoveryAuthKey,
  type KdfParams,
  type KeyBundle,
  resetPasswordWithRecovery,
  unlockWithPassword,
} from '@diet/crypto';
import { normalizeUsername, USERNAME_RE } from '@diet/shared';
import { type DietDB, markRemoteTransaction, SYNCED_TABLES } from '../db/db';
import type { Api } from './api';

export const MIN_ACCOUNT_PASSWORD = 10;

/** Solo para tests: Argon2id barato. */
export interface KdfOpts {
  kdf?: KdfParams;
  allowWeakKdf?: boolean;
}

export function validateUsername(u: string): string {
  const n = normalizeUsername(u);
  if (!USERNAME_RE.test(n)) {
    throw new Error(
      'Usa entre 3 y 32 caracteres: letras sin acentos, números, punto, guion o guion bajo.',
    );
  }
  return n;
}

export function validateNewPassword(pw: string, repeat: string): void {
  if (pw.length < MIN_ACCOUNT_PASSWORD) {
    throw new Error(`La contraseña debe tener al menos ${MIN_ACCOUNT_PASSWORD} caracteres.`);
  }
  if (pw !== repeat) throw new Error('Las contraseñas no coinciden.');
}

async function saveAccount(
  db: DietDB,
  username: string,
  token: string,
  bundle: KeyBundle,
  keys: DataKeys,
) {
  await db.account.put({
    id: 'me',
    username,
    token,
    bundle,
    dek: keys.dek,
    idKey: keys.idKey,
    lastRev: 0,
  });
}

/** Al entrar en una cuenta, todo lo local se sube para unirlo con lo del servidor. */
async function markAllDirty(db: DietDB) {
  await db.transaction(
    'rw',
    SYNCED_TABLES.map((t) => db.table(t)),
    async () => {
      for (const t of SYNCED_TABLES) {
        await db.table(t).toCollection().modify({ _dirty: 1 });
      }
    },
  );
}

/**
 * En un dispositivo sin ningún registro, las comidas por defecto (nunca
 * sincronizadas) se descartan para no duplicar las de la cuenta.
 */
async function dropUntouchedDefaults(db: DietDB) {
  if ((await db.entries.count()) > 0) return;
  await db.transaction('rw', db.slots, async () => {
    markRemoteTransaction();
    await db.slots.clear();
  });
}

/** Crea la cuenta en el servidor. Devuelve la clave de recuperación (mostrar una sola vez). */
export async function signUp(
  db: DietDB,
  api: Api,
  usernameInput: string,
  password: string,
  opts: KdfOpts = {},
): Promise<{ recoveryKey: string }> {
  const username = validateUsername(usernameInput);
  const acc = await createAccount(password, opts);
  const s = await api.register({
    username,
    authKey: acc.auth.authKey,
    recoveryAuthKey: acc.auth.recoveryAuthKey,
    bundle: acc.bundle,
  });
  await markAllDirty(db);
  await saveAccount(db, username, s.token, acc.bundle, acc);
  return { recoveryKey: acc.recoveryKey };
}

export async function signIn(
  db: DietDB,
  api: Api,
  usernameInput: string,
  password: string,
  opts: KdfOpts = {},
): Promise<void> {
  const username = validateUsername(usernameInput);
  const pre = await api.prelogin(username);
  const authKey = await deriveAuthKey(password, pre.kdf, pre.salt, opts);
  const s = await api.login({ username, authKey });
  const keys = await unlockWithPassword(password, s.bundle, opts);
  const previous = await db.account.get('me');
  if (previous?.username !== username) {
    await dropUntouchedDefaults(db);
    await markAllDirty(db);
  }
  await saveAccount(db, username, s.token, s.bundle, keys);
  // Misma cuenta (sesión renovada): se conserva el punto de sincronización.
  if (previous?.username === username) await db.account.update('me', { lastRev: previous.lastRev });
}

/** Contraseña olvidada: con la clave de recuperación se fija una nueva y se entra. */
export async function recoverAccount(
  db: DietDB,
  api: Api,
  usernameInput: string,
  recoveryKey: string,
  newPassword: string,
  opts: KdfOpts = {},
): Promise<void> {
  const username = validateUsername(usernameInput);
  const recoveryAuthKey = await deriveRecoveryAuthKey(recoveryKey);
  const { bundle } = await api.recoveryBundle({ username, recoveryAuthKey });
  const reset = await resetPasswordWithRecovery(recoveryKey, newPassword, bundle, opts);
  const s = await api.recover({
    username,
    recoveryAuthKey,
    newAuthKey: reset.authKey,
    kdf: reset.bundle.kdf,
    salt: reset.bundle.salt,
    wrappedDek: reset.bundle.wrappedDek,
  });
  const previous = await db.account.get('me');
  if (previous?.username !== username) {
    await dropUntouchedDefaults(db);
    await markAllDirty(db);
  }
  await saveAccount(db, username, s.token, s.bundle, reset);
}

export async function changeAccountPassword(
  db: DietDB,
  api: Api,
  current: string,
  next: string,
  opts: KdfOpts = {},
): Promise<void> {
  const acc = await db.account.get('me');
  if (!acc) throw new Error('No hay ninguna cuenta en este dispositivo.');
  const currentAuth = await deriveAuthKey(current, acc.bundle.kdf, acc.bundle.salt, opts);
  const changed = await changePassword(current, next, acc.bundle, opts);
  const { bundle } = await api.changePassword(acc.token, {
    authKey: currentAuth,
    newAuthKey: changed.authKey,
    kdf: changed.bundle.kdf,
    salt: changed.bundle.salt,
    wrappedDek: changed.bundle.wrappedDek,
  });
  await db.account.update('me', { bundle });
}

/** Cierra la sesión en este dispositivo. Los datos locales se conservan. */
export async function signOut(db: DietDB, api: Api): Promise<void> {
  const acc = await db.account.get('me');
  if (!acc) return;
  try {
    await api.logout(acc.token);
  } catch {
    // Sin conexión o sesión ya caducada: se cierra igualmente en local.
  }
  await db.account.delete('me');
}

/** Borra la cuenta y todos los datos del servidor. Los datos locales se conservan. */
export async function deleteRemoteAccount(
  db: DietDB,
  api: Api,
  password: string,
  opts: KdfOpts = {},
): Promise<void> {
  const acc = await db.account.get('me');
  if (!acc) return;
  const authKey = await deriveAuthKey(password, acc.bundle.kdf, acc.bundle.salt, opts);
  await api.deleteAccount(acc.token, authKey);
  await db.account.delete('me');
  await markAllDirty(db);
}
