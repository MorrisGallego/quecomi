import { describe, expect, test } from 'bun:test';
import type { PushPayload, PushRegisterResponse, PushSubscriptionWire } from '@diet/shared';
import { createApp } from './app';
import { openDb } from './db';
import { localNow, type PushSender, runDue, type SendResult } from './push';

function fakeSender(results: SendResult[] = []) {
  const sent: { sub: PushSubscriptionWire; payload: PushPayload }[] = [];
  const sender: PushSender = {
    publicKey: 'BPUBLICKEY',
    async send(sub, payload) {
      sent.push({ sub, payload });
      return results.shift() ?? 'ok';
    },
  };
  return { sender, sent };
}

function setup(results?: SendResult[]) {
  const db = openDb(':memory:');
  const { sender, sent } = fakeSender(results);
  const app = createApp({ db, pushSender: sender });
  const call = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      `/api${path}`,
      {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { ip: '1.2.3.4' },
    );
  return { db, sender, sent, call };
}

const sub = (n = 1): PushSubscriptionWire => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/dispositivo-${n}`,
  keys: { p256dh: 'BKx7example_p256dh', auth: 'authsecret123' },
});
const TZ = 'Europe/Madrid';
// 30 nov 2026 es invierno: Madrid = UTC+1.
const at = (hhmm: string) => new Date(`2026-11-30T${hhmm}:00+01:00`);

async function register(
  call: ReturnType<typeof setup>['call'],
  items = [{ key: 'clave-desayuno', time: '08:30' }],
) {
  const res = await call('POST', '/push/devices', { subscription: sub(), timezone: TZ, items });
  expect(res.status).toBe(201);
  return (await res.json()) as PushRegisterResponse;
}

describe('hora local', () => {
  test('convierte a la zona horaria del dispositivo', () => {
    expect(localNow(at('08:30'), TZ)).toEqual({ date: '2026-11-30', minutes: 8 * 60 + 30 });
    expect(localNow(at('00:15'), 'America/New_York')).toEqual({
      date: '2026-11-29',
      minutes: 18 * 60 + 15,
    });
  });
});

describe('registro de dispositivos', () => {
  test('clave pública VAPID', async () => {
    const { call } = setup();
    expect(await (await call('GET', '/push/vapid')).json()).toEqual({ publicKey: 'BPUBLICKEY' });
  });

  test('valida suscripción, zona horaria y horario', async () => {
    const { call } = setup();
    const ok = { subscription: sub(), timezone: TZ, items: [{ key: 'clave-123', time: '08:00' }] };
    const bad = [
      { ...ok, subscription: { ...sub(), endpoint: 'http://inseguro.example/x' } },
      { ...ok, subscription: { endpoint: 'nada', keys: {} } },
      { ...ok, timezone: 'Marte/Olympus' },
      { ...ok, items: [{ key: 'x', time: '08:00' }] },
      { ...ok, items: [{ key: 'clave-123', time: '25:00' }] },
      {
        ...ok,
        items: Array.from({ length: 13 }, (_, i) => ({ key: `clave-${i}xx`, time: '08:00' })),
      },
      { ...ok, items: [ok.items[0], ok.items[0]] },
    ];
    for (const b of bad) expect((await call('POST', '/push/devices', b)).status).toBe(400);
    expect((await call('POST', '/push/devices', ok)).status).toBe(201);
  });

  test('actualizar y borrar exigen el secreto del dispositivo', async () => {
    const { call, db } = setup();
    const { deviceId, secret } = await register(call);
    const body = {
      subscription: sub(),
      timezone: TZ,
      items: [{ key: 'clave-cena-x', time: '21:30' }],
    };
    expect((await call('PUT', `/push/devices/${deviceId}`, body)).status).toBe(404);
    expect(
      (await call('PUT', `/push/devices/${deviceId}`, body, { 'X-Push-Secret': 'mal' })).status,
    ).toBe(404);
    expect(
      (await call('PUT', `/push/devices/${deviceId}`, body, { 'X-Push-Secret': secret })).status,
    ).toBe(204);
    expect(db.query('SELECT key, time FROM push_items').all()).toEqual([
      { key: 'clave-cena-x', time: '21:30' },
    ]);
    expect(
      (await call('DELETE', `/push/devices/${deviceId}`, undefined, { 'X-Push-Secret': secret }))
        .status,
    ).toBe(204);
    expect((db.query('SELECT COUNT(*) n FROM push_items').get() as { n: number }).n).toBe(0);
  });

  test('registrar de nuevo la misma suscripción sustituye la anterior', async () => {
    const { call, db } = setup();
    await register(call);
    await register(call);
    expect((db.query('SELECT COUNT(*) n FROM push_devices').get() as { n: number }).n).toBe(1);
  });

  test('el servidor no guarda nada que identifique comidas ni cuentas', async () => {
    const { call, db } = setup();
    await register(call);
    const cols = db.query('SELECT * FROM push_devices').get() as Record<string, unknown>;
    expect(Object.keys(cols).sort()).toEqual(
      ['auth', 'created_at', 'endpoint', 'id', 'p256dh', 'secret_hash', 'tz', 'updated_at'].sort(),
    );
  });
});

describe('programador', () => {
  test('envía a su hora local, una vez al día, con margen de 30 min', async () => {
    const { call, db, sender, sent } = setup();
    await register(call);
    expect(await runDue(db, sender, at('08:29'))).toBe(0);
    expect(await runDue(db, sender, at('08:30'))).toBe(1);
    expect(sent[0]?.payload).toEqual({ key: 'clave-desayuno', date: '2026-11-30' });
    expect(sent[0]?.sub.endpoint).toBe(sub().endpoint);
    expect(await runDue(db, sender, at('08:31'))).toBe(0); // ya enviado hoy
    // Al día siguiente vuelve a tocar.
    expect(await runDue(db, sender, new Date('2026-12-01T08:45:00+01:00'))).toBe(1);
  });

  test('no envía avisos con más de 30 min de retraso', async () => {
    const { call, db, sender } = setup();
    await register(call);
    expect(await runDue(db, sender, at('09:00'))).toBe(0);
  });

  test('un descarte evita el aviso de ese día', async () => {
    const { call, db, sender } = setup();
    const { deviceId, secret } = await register(call);
    const skip = (date: string) =>
      call(
        'POST',
        `/push/devices/${deviceId}/skip`,
        { key: 'clave-desayuno', date },
        { 'X-Push-Secret': secret },
      );
    expect((await skip('ayer')).status).toBe(400);
    expect((await skip('2026-11-30')).status).toBe(204);
    expect(await runDue(db, sender, at('08:30'))).toBe(0);
    expect(await runDue(db, sender, new Date('2026-12-01T08:30:00+01:00'))).toBe(1);
  });

  test('actualizar el horario conserva lo ya enviado hoy', async () => {
    const { call, db, sender } = setup();
    const { deviceId, secret } = await register(call);
    await runDue(db, sender, at('08:30'));
    await call(
      'PUT',
      `/push/devices/${deviceId}`,
      { subscription: sub(), timezone: TZ, items: [{ key: 'clave-desayuno', time: '08:30' }] },
      { 'X-Push-Secret': secret },
    );
    expect(await runDue(db, sender, at('08:35'))).toBe(0);
  });

  test('una suscripción caducada (410) se elimina; un error temporal se reintenta', async () => {
    const { call, db, sender } = setup(['error', 'ok']);
    await register(call);
    expect(await runDue(db, sender, at('08:30'))).toBe(0);
    expect(await runDue(db, sender, at('08:31'))).toBe(1);

    const s2 = setup(['gone']);
    await register(s2.call);
    await runDue(s2.db, s2.sender, at('08:30'));
    expect((s2.db.query('SELECT COUNT(*) n FROM push_devices').get() as { n: number }).n).toBe(0);
  });

  test('aviso de prueba', async () => {
    const { call, sent } = setup();
    const { deviceId, secret } = await register(call);
    const res = await call(
      'POST',
      `/push/devices/${deviceId}/test`,
      {},
      { 'X-Push-Secret': secret },
    );
    expect(res.status).toBe(204);
    expect(sent[0]?.payload.test).toBe(true);
  });
});
