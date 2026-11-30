import { toLocalDate } from '@diet/shared';
import { DietDB } from '../db/db';
import { listCurrentSlots, saveMeal, updateSettings } from '../db/repo';
import { type PushHttp, PushHttpError, refreshSchedule, sendSkips } from './client';
import { EOD } from './schedule';

let db: DietDB;
beforeEach(async () => {
  db = new DietDB(`test-${crypto.randomUUID()}`);
  await db.open();
});
afterEach(async () => {
  await db.delete();
  vi.unstubAllGlobals();
});

function fakeHttp() {
  const calls: { op: string; body?: unknown }[] = [];
  const http: PushHttp & { calls: typeof calls; failUpdate?: number } = {
    calls,
    vapidKey: async () => 'BPUB',
    register: async (req) => {
      calls.push({ op: 'register', body: req });
      return { deviceId: 'dev-2', secret: 'sec-2' };
    },
    update: async (_row, req) => {
      calls.push({ op: 'update', body: req });
      if (http.failUpdate) throw new PushHttpError(http.failUpdate, 'x');
    },
    remove: async () => {
      calls.push({ op: 'remove' });
    },
    skip: async (_row, req) => {
      calls.push({ op: 'skip', body: req });
    },
    test: async () => {
      calls.push({ op: 'test' });
    },
  };
  return http;
}

function stubServiceWorker() {
  const sub = {
    endpoint: 'https://push.example/abc',
    toJSON: () => ({ keys: { p256dh: 'p256', auth: 'auth' } }),
  };
  vi.stubGlobal('navigator', {
    ...navigator,
    serviceWorker: {
      ready: Promise.resolve({ pushManager: { getSubscription: async () => sub } }),
    },
  });
}

async function enable(keys: Record<string, string>) {
  await db.push.put({
    id: 'me',
    deviceId: 'dev-1',
    secret: 'sec-1',
    endpoint: 'x',
    keys,
    skipsSent: [],
  });
}

describe('descartes de avisos', () => {
  it('avisa solo de las comidas registradas hoy, una vez, y del resumen al completar', async () => {
    const today = toLocalDate(new Date());
    const slots = await listCurrentSlots(db, today);
    const keys = Object.fromEntries([
      ...slots.map((s, i) => [s.id, `clave-${i}xxx`]),
      [EOD, 'clave-eodxx'],
    ]);
    await enable(keys);
    const http = fakeHttp();

    expect(await sendSkips(db, http)).toBe(0);
    await saveMeal(db, { date: today, slotId: slots[0]!.id, description: 'x' });
    await saveMeal(db, { date: '2026-01-01', slotId: slots[1]!.id, description: 'otro día' });
    expect(await sendSkips(db, http)).toBe(1);
    expect(http.calls).toEqual([{ op: 'skip', body: { key: 'clave-0xxx', date: today } }]);
    expect(await sendSkips(db, http)).toBe(0);

    for (const s of slots.slice(1))
      await saveMeal(db, { date: today, slotId: s.id, description: 'x' });
    expect(await sendSkips(db, http)).toBe(slots.length); // las 4 restantes + el resumen
    expect(http.calls.at(-1)).toEqual({ op: 'skip', body: { key: 'clave-eodxx', date: today } });
  });

  it('sin avisos activados no hace nada', async () => {
    expect(await sendSkips(db, fakeHttp())).toBe(0);
  });
});

describe('actualizar el horario', () => {
  it('envía horas y claves, sin nombres de comidas, y conserva las claves', async () => {
    stubServiceWorker();
    await enable({});
    await updateSettings(db, { reminderDelayMin: 0 });
    const http = fakeHttp();
    await refreshSchedule(db, http);

    const req = http.calls[0]?.body as { items: { key: string; time: string }[]; timezone: string };
    expect(req.items.map((i) => i.time)).toEqual([
      '08:00',
      '11:00',
      '14:00',
      '17:30',
      '21:00',
      '22:30',
    ]);
    expect(JSON.stringify(req)).not.toMatch(/Desayuno|Merienda|Cena/);
    const row = await db.push.get('me');
    expect(Object.keys(row!.keys)).toHaveLength(6);

    await refreshSchedule(db, http);
    expect((await db.push.get('me'))!.keys).toEqual(row!.keys);
  });

  it('si el servidor olvidó el dispositivo, se registra de nuevo', async () => {
    stubServiceWorker();
    await enable({});
    const http = fakeHttp();
    http.failUpdate = 404;
    await refreshSchedule(db, http);
    expect(http.calls.map((c) => c.op)).toEqual(['update', 'register']);
    expect((await db.push.get('me'))?.deviceId).toBe('dev-2');
  });
});
