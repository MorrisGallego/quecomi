import { describe, expect, test } from 'bun:test';
import type { ShareCreateResponse } from '@diet/shared';
import { createApp } from './app';
import { openDb } from './db';
import { purgeExpiredShares } from './shares';

const DAY = 86_400_000;

function setup(extra: Parameters<typeof createApp>[0] = {}) {
  const db = openDb(':memory:');
  let t = 1_700_000_000_000;
  const clock = { advance: (ms: number) => (t += ms) };
  const app = createApp({ db, now: () => t, ...extra });
  const req = (method: string, path: string, init: RequestInit = {}, ip = '1.2.3.4') =>
    app.request(`/api${path}`, { method, ...init }, { ip });
  const create = (bytes = new Uint8Array(64).fill(7), days = 7, ip?: string) =>
    req(
      'POST',
      `/shares?days=${days}`,
      { body: bytes, headers: { 'Content-Type': 'application/octet-stream' } },
      ip,
    );
  return { db, clock, req, create, now: () => t };
}

describe('enlaces para compartir', () => {
  test('se crean sin cuenta y se leen con el id hasta que caducan', async () => {
    const s = setup();
    const bytes = new Uint8Array(100).map((_, i) => i);
    const res = await s.create(bytes, 7);
    expect(res.status).toBe(201);
    const { id, secret, expiresAt } = (await res.json()) as ShareCreateResponse;
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secret).toBeTruthy();
    expect(expiresAt).toBe(s.now() + 7 * DAY);

    const got = await s.req('GET', `/shares/${id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get('X-Share-Expires-At')).toBe(String(expiresAt));
    expect(got.headers.get('Cache-Control')).toBe('no-store');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);

    s.clock.advance(7 * DAY);
    expect((await s.req('GET', `/shares/${id}`)).status).toBe(404);
    expect(purgeExpiredShares(s.db, s.now())).toBe(1);
  });

  test('solo se aceptan las duraciones previstas y contenidos con sentido', async () => {
    const s = setup();
    expect((await s.create(undefined, 3)).status).toBe(400);
    expect((await s.create(undefined, 365)).status).toBe(400);
    expect((await s.create(new Uint8Array(10))).status).toBe(400);
    expect((await s.req('GET', '/shares/corto')).status).toBe(400);
  });

  test('revocar exige el secreto', async () => {
    const s = setup();
    const { id, secret } = (await (await s.create()).json()) as ShareCreateResponse;
    const del = (h?: string) =>
      s.req('DELETE', `/shares/${id}`, { headers: h ? { 'X-Share-Secret': h } : {} });
    expect((await del()).status).toBe(403);
    expect((await del('otro-secreto')).status).toBe(403);
    expect((await s.req('GET', `/shares/${id}`)).status).toBe(200);
    expect((await del(secret)).status).toBe(204);
    expect((await s.req('GET', `/shares/${id}`)).status).toBe(404);
    // Revocar de nuevo no falla.
    expect((await del(secret)).status).toBe(204);
  });

  test('límite de enlaces por IP y de espacio total', async () => {
    const s = setup({
      shareRateLimit: { max: 2, windowMs: 60_000 },
      shareQuotaBytes: 150,
    });
    expect((await s.create(new Uint8Array(100))).status).toBe(201);
    // Sin espacio para otro de 100 bytes.
    expect((await s.create(new Uint8Array(100))).status).toBe(507);
    // Tercero desde la misma IP: bloqueado; desde otra, permitido.
    expect((await s.create(new Uint8Array(40))).status).toBe(429);
    expect((await s.create(new Uint8Array(40), 1, '5.6.7.8')).status).toBe(201);
    // Al caducar se libera el espacio.
    s.clock.advance(7 * DAY);
    expect((await s.create(new Uint8Array(100), 1, '9.9.9.9')).status).toBe(201);
  });
});
