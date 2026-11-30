import { describe, expect, test } from 'bun:test';
import {
  changePassword,
  createAccount,
  deriveAuthKey,
  deriveRecoveryAuthKey,
  fromBase64Url,
  openBlob,
  openRecord,
  resetPasswordWithRecovery,
  sealBlob,
  sealRecord,
  toBase64Url,
  unlockWithPassword,
} from '@diet/crypto';
import type { PullResponse, SessionResponse } from '@diet/shared';
import { createApp } from './app';
import { openDb } from './db';

const WEAK = { alg: 'argon2id' as const, m: 8 * 1024, t: 1, p: 1 };
const kopts = { kdf: WEAK, allowWeakKdf: true };

function setup(extra: Parameters<typeof createApp>[0] = {}) {
  const db = openDb(':memory:');
  const app = createApp({ db, ...extra });
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload: BodyInit | undefined;
    if (body instanceof Uint8Array) {
      payload = body as Uint8Array<ArrayBuffer>;
      headers['Content-Type'] = 'application/octet-stream';
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    return app.request(`/api${path}`, { method, headers, body: payload }, { ip: '1.2.3.4' });
  };
  return { db, app, call };
}

async function register(
  call: ReturnType<typeof setup>['call'],
  username = 'ana',
  password = 'pw-larga-1',
) {
  const acc = await createAccount(password, kopts);
  const res = await call('POST', '/auth/register', {
    username,
    authKey: acc.auth.authKey,
    recoveryAuthKey: acc.auth.recoveryAuthKey,
    bundle: acc.bundle,
  });
  expect(res.status).toBe(201);
  const session = (await res.json()) as SessionResponse;
  return { acc, token: session.token };
}

const opaqueId = () => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

describe('salud', () => {
  test('GET /api/health', async () => {
    const { call } = setup();
    const res = await call('GET', '/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('cuentas', () => {
  test('registro, prelogin, login y bundle', async () => {
    const { call } = setup();
    const { acc } = await register(call);

    const pre = (await (await call('POST', '/auth/prelogin', { username: 'ANA ' })).json()) as {
      salt: string;
      kdf: typeof WEAK;
    };
    expect(pre).toEqual({ salt: acc.bundle.salt, kdf: WEAK });

    const authKey = await deriveAuthKey('pw-larga-1', pre.kdf, pre.salt, kopts);
    const res = await call('POST', '/auth/login', { username: 'ana', authKey });
    expect(res.status).toBe(200);
    const s = (await res.json()) as SessionResponse;
    expect(s.bundle).toEqual(acc.bundle);
    const { dek } = await unlockWithPassword('pw-larga-1', s.bundle, kopts);
    expect(await openRecord(dek, 'x', await sealRecord(acc.dek, 'x', 1))).toBe(1);
  });

  test('usuario duplicado, datos no válidos y login fallido genérico', async () => {
    const { call } = setup();
    await register(call);
    const acc = await createAccount('otra', kopts);
    const dup = await call('POST', '/auth/register', {
      username: 'ana',
      authKey: acc.auth.authKey,
      recoveryAuthKey: acc.auth.recoveryAuthKey,
      bundle: acc.bundle,
    });
    expect(dup.status).toBe(409);
    expect((await call('POST', '/auth/register', { username: 'a' })).status).toBe(400);
    expect((await call('POST', '/auth/register', 'no-json' as unknown as object)).status).toBe(400);
    expect(
      (
        await call('POST', '/auth/register', {
          ...acc.auth,
          username: 'bob',
          bundle: { ...acc.bundle, kdf: { alg: 'argon2id', m: 1, t: 1, p: 1 } },
        })
      ).status,
    ).toBe(400);

    const wrong = await call('POST', '/auth/login', { username: 'ana', authKey: acc.auth.authKey });
    const ghost = await call('POST', '/auth/login', {
      username: 'nadie',
      authKey: acc.auth.authKey,
    });
    expect(wrong.status).toBe(401);
    expect(ghost.status).toBe(401);
    expect(await wrong.json()).toEqual(await ghost.json());
  });

  test('prelogin de un usuario inexistente da una sal señuelo estable', async () => {
    const { call } = setup();
    const a = await (await call('POST', '/auth/prelogin', { username: 'fantasma' })).json();
    const b = await (await call('POST', '/auth/prelogin', { username: 'fantasma' })).json();
    const c = await (await call('POST', '/auth/prelogin', { username: 'otro' })).json();
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect((a as { kdf: unknown }).kdf).toEqual({ alg: 'argon2id', m: 65536, t: 3, p: 1 });
  });

  test('limita los intentos de login por usuario', async () => {
    const { call } = setup({ authRateLimit: { max: 3, windowMs: 60_000 } });
    const bad = toBase64Url(new Uint8Array(32));
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await call('POST', '/auth/login', { username: 'ana', authKey: bad })).status);
    }
    expect(codes).toEqual([401, 401, 401, 429, 429]);
  });

  test('sesiones: sin token, token falso, logout y caducidad', async () => {
    let t = 1_000_000;
    const { call } = setup({ now: () => t, sessionTtlMs: 10_000 });
    const { token } = await register(call);
    expect((await call('GET', '/account')).status).toBe(401);
    expect((await call('GET', '/account', undefined, 'falso')).status).toBe(401);
    expect((await call('GET', '/account', undefined, token)).status).toBe(200);
    t += 20_000;
    expect((await call('GET', '/account', undefined, token)).status).toBe(401);

    const { token: t2 } = await register(call, 'bea');
    expect((await call('POST', '/auth/logout', undefined, t2)).status).toBe(204);
    expect((await call('GET', '/account', undefined, t2)).status).toBe(401);
  });

  test('cambio de contraseña: exige la actual y cierra otras sesiones', async () => {
    const { call } = setup();
    const { acc, token } = await register(call);
    const login = await call('POST', '/auth/login', { username: 'ana', authKey: acc.auth.authKey });
    const other = ((await login.json()) as SessionResponse).token;

    const next = await changePassword('pw-larga-1', 'nueva-pw-2', acc.bundle, kopts);
    const body = {
      authKey: acc.auth.authKey,
      newAuthKey: next.authKey,
      kdf: next.bundle.kdf,
      salt: next.bundle.salt,
      wrappedDek: next.bundle.wrappedDek,
    };
    expect(
      (await call('POST', '/auth/change-password', { ...body, authKey: next.authKey }, token))
        .status,
    ).toBe(403);
    const res = await call('POST', '/auth/change-password', body, token);
    expect(res.status).toBe(200);
    expect((await call('GET', '/account', undefined, token)).status).toBe(200);
    expect((await call('GET', '/account', undefined, other)).status).toBe(401);

    expect(
      (await call('POST', '/auth/login', { username: 'ana', authKey: acc.auth.authKey })).status,
    ).toBe(401);
    const ok = await call('POST', '/auth/login', { username: 'ana', authKey: next.authKey });
    const { bundle } = (await ok.json()) as SessionResponse;
    await unlockWithPassword('nueva-pw-2', bundle, kopts);
  });

  test('recuperación con la clave de recuperación', async () => {
    const { call } = setup();
    const { acc } = await register(call);
    const recoveryAuthKey = await deriveRecoveryAuthKey(acc.recoveryKey);

    const bad = await call('POST', '/auth/recovery-bundle', {
      username: 'ana',
      recoveryAuthKey: acc.auth.authKey,
    });
    expect(bad.status).toBe(401);
    const res = await call('POST', '/auth/recovery-bundle', { username: 'ana', recoveryAuthKey });
    const { bundle } = (await res.json()) as { bundle: typeof acc.bundle };

    const reset = await resetPasswordWithRecovery(acc.recoveryKey, 'nueva-pw-3', bundle, kopts);
    const rec = await call('POST', '/auth/recover', {
      username: 'ana',
      recoveryAuthKey,
      newAuthKey: reset.authKey,
      kdf: reset.bundle.kdf,
      salt: reset.bundle.salt,
      wrappedDek: reset.bundle.wrappedDek,
    });
    expect(rec.status).toBe(200);
    expect(
      (await call('POST', '/auth/login', { username: 'ana', authKey: reset.authKey })).status,
    ).toBe(200);
  });

  test('borrar la cuenta elimina todo', async () => {
    const { call, db } = setup();
    const { acc, token } = await register(call);
    await call(
      'POST',
      '/sync',
      { records: [{ id: opaqueId(), data: toBase64Url(await sealRecord(acc.dek, 'r', 1)) }] },
      token,
    );
    await call(
      'PUT',
      `/blobs/${opaqueId()}`,
      await sealBlob(acc.dek, 'p', 'full', new Uint8Array(10)),
      token,
    );
    expect(
      (await call('POST', '/account/delete', { authKey: acc.auth.recoveryAuthKey }, token)).status,
    ).toBe(403);
    expect(
      (await call('POST', '/account/delete', { authKey: acc.auth.authKey }, token)).status,
    ).toBe(204);
    for (const t of ['users', 'sessions', 'records', 'blobs']) {
      expect((db.query(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n).toBe(0);
    }
  });
});

describe('sincronización', () => {
  test('dos dispositivos convergen y el servidor solo guarda datos cifrados', async () => {
    const { call, db } = setup();
    const { acc, token } = await register(call);

    const secret = 'Lentejas con chorizo del 30 de noviembre';
    const ids = Array.from({ length: 3 }, opaqueId);
    const push = await call(
      'POST',
      '/sync',
      {
        records: await Promise.all(
          ids.map(async (id, i) => ({
            id,
            data: toBase64Url(
              await sealRecord(acc.dek, id, { kind: 'entry', description: `${secret} #${i}` }),
            ),
          })),
        ),
      },
      token,
    );
    expect(await push.json()).toEqual({ rev: 3 });
    const photo = new TextEncoder().encode(`JPEG ${secret}`);
    const blobId = opaqueId();
    expect(
      (await call('PUT', `/blobs/${blobId}`, await sealBlob(acc.dek, blobId, 'full', photo), token))
        .status,
    ).toBe(204);

    // Segundo dispositivo: login + pull desde 0.
    const login = (await (
      await call('POST', '/auth/login', { username: 'ana', authKey: acc.auth.authKey })
    ).json()) as SessionResponse;
    const { dek } = await unlockWithPassword('pw-larga-1', login.bundle, kopts);
    const pulled = (await (
      await call('GET', '/sync?since=0', undefined, login.token)
    ).json()) as PullResponse;
    expect(pulled.rev).toBe(3);
    expect(pulled.more).toBe(false);
    const values = await Promise.all(
      pulled.records.map((r) =>
        openRecord<{ description: string }>(dek, r.id, fromBase64Url(r.data)),
      ),
    );
    expect(values.map((v) => v.description)).toEqual([0, 1, 2].map((i) => `${secret} #${i}`));
    const blob = new Uint8Array(
      await (await call('GET', `/blobs/${blobId}`, undefined, login.token)).arrayBuffer(),
    );
    expect(await openBlob(dek, blobId, 'full', blob)).toEqual(photo);

    // Actualizar un registro le da una revisión nueva; el pull incremental solo trae ese.
    const upd = await call(
      'POST',
      '/sync',
      { records: [{ id: ids[1], data: toBase64Url(await sealRecord(dek, ids[1]!, { v: 2 })) }] },
      login.token,
    );
    expect(await upd.json()).toEqual({ rev: 4 });
    const inc = (await (
      await call('GET', '/sync?since=3', undefined, token)
    ).json()) as PullResponse;
    expect(inc.records.map((r) => [r.id, r.rev])).toEqual([[ids[1]!, 4]]);

    // Escaneo de la BD: ningún texto en claro, ni la sal señuelo revela nada.
    const dump = JSON.stringify(
      ['users', 'records', 'blobs', 'sessions', 'meta'].map((t) =>
        db
          .query(`SELECT * FROM ${t}`)
          .all()
          .map((row) =>
            Object.values(row as object).map((x) =>
              x instanceof Uint8Array ? Buffer.from(x).toString('latin1') : String(x),
            ),
          ),
      ),
    );
    for (const needle of [
      'Lentejas',
      'chorizo',
      'noviembre',
      'JPEG',
      'entry',
      'description',
      'pw-larga-1',
      acc.auth.authKey,
      acc.recoveryKey,
    ]) {
      expect(dump).not.toContain(needle);
    }
  });

  test('paginación del pull', async () => {
    const { call } = setup();
    const { acc, token } = await register(call);
    const data = toBase64Url(await sealRecord(acc.dek, 'x', 0));
    for (let b = 0; b < 3; b++) {
      await call(
        'POST',
        '/sync',
        { records: Array.from({ length: 200 }, () => ({ id: opaqueId(), data })) },
        token,
      );
    }
    const p1 = (await (
      await call('GET', '/sync?since=0', undefined, token)
    ).json()) as PullResponse;
    expect(p1.records.length).toBe(500);
    expect(p1.more).toBe(true);
    expect(p1.rev).toBe(500);
    const p2 = (await (
      await call('GET', `/sync?since=${p1.rev}`, undefined, token)
    ).json()) as PullResponse;
    expect(p2.records.length).toBe(100);
    expect(p2.more).toBe(false);
    expect(p2.rev).toBe(600);
  });

  test('aislamiento entre cuentas y validaciones', async () => {
    const { call } = setup();
    const a = await register(call, 'ana');
    const b = await register(call, 'bea');
    const blobId = opaqueId();
    await call(
      'PUT',
      `/blobs/${blobId}`,
      await sealBlob(a.acc.dek, blobId, 'full', new Uint8Array(5)),
      a.token,
    );
    expect((await call('GET', `/blobs/${blobId}`, undefined, b.token)).status).toBe(404);
    await call(
      'POST',
      '/sync',
      { records: [{ id: opaqueId(), data: toBase64Url(await sealRecord(a.acc.dek, 'x', 1)) }] },
      a.token,
    );
    const pb = (await (
      await call('GET', '/sync?since=0', undefined, b.token)
    ).json()) as PullResponse;
    expect(pb.records).toEqual([]);

    expect(
      (await call('POST', '/sync', { records: [{ id: 'corto', data: 'x' }] }, a.token)).status,
    ).toBe(400);
    expect((await call('POST', '/sync', { records: 'x' }, a.token)).status).toBe(400);
    expect((await call('GET', '/sync?since=-1', undefined, a.token)).status).toBe(400);
    expect((await call('GET', '/blobs/x!', undefined, a.token)).status).toBe(400);
    expect((await call('PUT', `/blobs/${opaqueId()}`, new Uint8Array(3), a.token)).status).toBe(
      400,
    );
    expect((await call('DELETE', `/blobs/${blobId}`, undefined, a.token)).status).toBe(204);
    expect((await call('GET', `/blobs/${blobId}`, undefined, a.token)).status).toBe(404);
  });

  test('respeta la cuota por cuenta', async () => {
    const { call } = setup({ quotaBytes: 2000 });
    const { acc, token } = await register(call);
    const big = await sealBlob(acc.dek, 'p', 'full', new Uint8Array(1500));
    expect((await call('PUT', `/blobs/${opaqueId()}`, big, token)).status).toBe(204);
    expect((await call('PUT', `/blobs/${opaqueId()}`, big, token)).status).toBe(413);
    const acct = await (await call('GET', '/account', undefined, token)).json();
    expect(acct).toMatchObject({ username: 'ana', quotaBytes: 2000 });
  });
});
