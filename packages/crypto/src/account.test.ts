import { describe, expect, test } from 'bun:test';
import {
  changePassword,
  createAccount,
  deriveAuthKey,
  deriveRecoveryAuthKey,
  type KeyBundle,
  opaqueId,
  resetPasswordWithRecovery,
  unlockWithPassword,
} from './account';
import { fromBase64Url, utf8 } from './encoding';
import { openRecord, sealRecord } from './envelope';
import { InvalidRecoveryKeyError, WrongPasswordError } from './errors';
import { DEFAULT_KDF } from './kdf';
import { openWithPassword, sealWithPassword } from './sealed';

const WEAK = { alg: 'argon2id' as const, m: 1024, t: 1, p: 1 };
const opts = { kdf: WEAK, allowWeakKdf: true };
const PW = 'correcto caballo batería grapa';

async function roundTrip(a: CryptoKey, b: CryptoKey) {
  const env = await sealRecord(a, 'r1', { x: 42 });
  return openRecord(b, 'r1', env);
}

describe('cuenta zero-knowledge', () => {
  test('crear y desbloquear con la contraseña da la misma DEK', async () => {
    const acc = await createAccount(PW, opts);
    const { dek, authKey } = await unlockWithPassword(PW, acc.bundle, opts);
    expect(await roundTrip(acc.dek, dek)).toEqual({ x: 42 });
    expect(authKey).toBe(acc.auth.authKey);
    expect(acc.dek.extractable).toBe(false);
    expect(dek.extractable).toBe(false);
  });

  test('lo que ve el servidor no contiene la contraseña ni la clave de recuperación', async () => {
    const acc = await createAccount(PW, opts);
    const serverView = JSON.stringify({ ...acc.bundle, ...acc.auth });
    expect(serverView).not.toContain(PW);
    expect(serverView).not.toContain(acc.recoveryKey);
    expect(serverView).not.toContain(acc.recoveryKey.replace(/-/g, ''));
    // authKey y recoveryAuthKey son independientes entre sí.
    expect(acc.auth.authKey).not.toBe(acc.auth.recoveryAuthKey);
    expect(fromBase64Url(acc.auth.authKey).length).toBe(32);
    // El bundle por defecto usa los parámetros robustos.
    expect(acc.bundle.kdf).toEqual(WEAK);
  });

  test('contraseña incorrecta → WrongPasswordError', async () => {
    const acc = await createAccount(PW, opts);
    await expect(unlockWithPassword('otra', acc.bundle, opts)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
  });

  test('la authKey de prelogin coincide y depende de la sal', async () => {
    const a = await createAccount(PW, opts);
    const b = await createAccount(PW, opts);
    expect(await deriveAuthKey(PW, WEAK, a.bundle.salt, opts)).toBe(a.auth.authKey);
    expect(a.auth.authKey).not.toBe(b.auth.authKey);
  });

  test('cambiar la contraseña conserva la DEK e invalida la anterior', async () => {
    const acc = await createAccount(PW, opts);
    const before = await sealRecord(acc.dek, 'r', { ok: true });
    const next = await changePassword(PW, 'nueva contraseña larga', acc.bundle, opts);

    expect(next.bundle.salt).not.toBe(acc.bundle.salt);
    expect(next.bundle.wrappedDekRecovery).toBe(acc.bundle.wrappedDekRecovery);
    expect(next.authKey).not.toBe(acc.auth.authKey);
    await expect(unlockWithPassword(PW, next.bundle, opts)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
    const { dek, authKey } = await unlockWithPassword('nueva contraseña larga', next.bundle, opts);
    expect(authKey).toBe(next.authKey);
    expect(await openRecord(dek, 'r', before)).toEqual({ ok: true });

    await expect(changePassword('mala', 'x', acc.bundle, opts)).rejects.toBeInstanceOf(
      WrongPasswordError,
    );
    await expect(changePassword(PW, '', acc.bundle, opts)).rejects.toThrow('vacía');
  });

  test('recuperar con la clave de recuperación y fijar contraseña nueva', async () => {
    const acc = await createAccount(PW, opts);
    const before = await sealRecord(acc.dek, 'r', 'dato');

    expect(await deriveRecoveryAuthKey(acc.recoveryKey)).toBe(acc.auth.recoveryAuthKey);
    const reset = await resetPasswordWithRecovery(acc.recoveryKey, 'otra nueva', acc.bundle, opts);
    expect(await openRecord(reset.dek, 'r', before)).toBe('dato');
    const { dek } = await unlockWithPassword('otra nueva', reset.bundle, opts);
    expect(await openRecord(dek, 'r', before)).toBe('dato');
    // La clave de recuperación sigue sirviendo.
    await resetPasswordWithRecovery(acc.recoveryKey, 'otra más', reset.bundle, opts);
  });

  test('una clave de recuperación de otra cuenta se rechaza', async () => {
    const a = await createAccount(PW, opts);
    const b = await createAccount(PW, opts);
    await expect(
      resetPasswordWithRecovery(b.recoveryKey, 'x', a.bundle, opts),
    ).rejects.toBeInstanceOf(InvalidRecoveryKeyError);
    await expect(deriveRecoveryAuthKey('ABCDE')).rejects.toBeInstanceOf(InvalidRecoveryKeyError);
  });

  test('parámetros débiles rechazados sin el permiso explícito; vacía rechazada', async () => {
    await expect(createAccount(PW, { kdf: WEAK })).rejects.toThrow('Parámetros');
    await expect(createAccount('', opts)).rejects.toThrow('vacía');
    const acc = await createAccount(PW, opts);
    const tampered: KeyBundle = { ...acc.bundle, kdf: { ...WEAK, m: 10_000_000 } };
    await expect(unlockWithPassword(PW, tampered, opts)).rejects.toThrow('Parámetros');
  });

  test('un bundle dañado da un error de formato, no "contraseña incorrecta"', async () => {
    const acc = await createAccount(PW, opts);
    const broken: KeyBundle = { ...acc.bundle, wrappedDek: '!!', wrappedDekRecovery: '!!' };
    await expect(unlockWithPassword(PW, broken, opts)).rejects.toBeInstanceOf(TypeError);
    await expect(changePassword(PW, 'x', broken, opts)).rejects.toBeInstanceOf(TypeError);
    await expect(
      resetPasswordWithRecovery(acc.recoveryKey, 'x', broken, opts),
    ).rejects.toBeInstanceOf(TypeError);
  });

  test('los parámetros por defecto son los robustos', () => {
    expect(DEFAULT_KDF).toEqual({ alg: 'argon2id', m: 65536, t: 3, p: 1 });
  });
});

describe('cifrado con contraseña (copias)', () => {
  test('ida y vuelta y contraseña incorrecta', async () => {
    const data = utf8(JSON.stringify({ hola: 'mundo' }));
    const sealed = await sealWithPassword('clave', data, opts);
    expect(sealed.kdf).toEqual(WEAK);
    expect(await openWithPassword('clave', sealed, opts)).toEqual(data);
    await expect(openWithPassword('otra', sealed, opts)).rejects.toBeInstanceOf(WrongPasswordError);
    await expect(sealWithPassword('', data, opts)).rejects.toThrow('vacía');
  });

  test('un sobre dañado no se confunde con contraseña incorrecta si no es descifrable', async () => {
    const sealed = await sealWithPassword('clave', utf8('x'), opts);
    await expect(openWithPassword('clave', { ...sealed, data: '!!' }, opts)).rejects.toBeInstanceOf(
      TypeError,
    );
  });
});

test('createAccount con parámetros por defecto (Argon2id 64 MiB) en un tiempo razonable', async () => {
  const t0 = performance.now();
  const acc = await createAccount(PW);
  const ms = performance.now() - t0;
  expect(acc.bundle.kdf).toEqual(DEFAULT_KDF);
  console.log(`createAccount con Argon2id 64 MiB/3: ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(15_000);
}, 20_000);

describe('identificadores opacos', () => {
  test('estables entre dispositivos de la misma cuenta y distintos entre cuentas', async () => {
    const a = await createAccount(PW, opts);
    const other = await unlockWithPassword(PW, a.bundle, opts);
    const b = await createAccount(PW, opts);
    const id1 = await opaqueId(a.idKey, 'entry:123');
    expect(id1).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await opaqueId(other.idKey, 'entry:123')).toBe(id1);
    expect(await opaqueId(a.idKey, 'entry:124')).not.toBe(id1);
    expect(await opaqueId(b.idKey, 'entry:123')).not.toBe(id1);
    expect(id1).not.toContain('entry');
    expect(a.idKey.extractable).toBe(false);
    const reset = await resetPasswordWithRecovery(a.recoveryKey, 'x-nueva', a.bundle, opts);
    expect(await opaqueId(reset.idKey, 'entry:123')).toBe(id1);
  });
});
