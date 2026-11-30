import {
  type PushRegisterRequest,
  type PushRegisterResponse,
  type PushSkipRequest,
  type PushSubscriptionWire,
  toLocalDate,
} from '@diet/shared';
import type { DietDB, PushRow } from '../db/db';
import { getSettings, listCurrentSlots, loadDay } from '../db/repo';
import { isIOS, isStandalone } from '../lib/install';
import { buildSchedule, EOD } from './schedule';

// ─── API HTTP de avisos ───────────────────────────────────────────────────────

export class PushHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface PushHttp {
  vapidKey(): Promise<string>;
  register(req: PushRegisterRequest): Promise<PushRegisterResponse>;
  update(row: PushRow, req: PushRegisterRequest): Promise<void>;
  remove(row: PushRow): Promise<void>;
  skip(row: PushRow, req: PushSkipRequest): Promise<void>;
  test(row: PushRow): Promise<void>;
}

export function pushHttp(base = '/api/push'): PushHttp {
  const call = async (method: string, path: string, body?: unknown, row?: PushRow) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (row) headers['X-Push-Secret'] = row.secret;
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch {
      throw new PushHttpError(0, 'Sin conexión con el servidor');
    }
    if (!res.ok) {
      let msg = `Error ${res.status}`;
      try {
        msg = ((await res.json()) as { error?: string }).error ?? msg;
      } catch {
        // sin cuerpo JSON
      }
      throw new PushHttpError(res.status, msg);
    }
    return res;
  };
  return {
    vapidKey: async () =>
      ((await (await call('GET', '/vapid')).json()) as { publicKey: string }).publicKey,
    register: async (req) =>
      (await (await call('POST', '/devices', req)).json()) as PushRegisterResponse,
    update: async (row, req) => {
      await call('PUT', `/devices/${row.deviceId}`, req, row);
    },
    remove: async (row) => {
      await call('DELETE', `/devices/${row.deviceId}`, undefined, row);
    },
    skip: async (row, req) => {
      await call('POST', `/devices/${row.deviceId}/skip`, req, row);
    },
    test: async (row) => {
      await call('POST', `/devices/${row.deviceId}/test`, {}, row);
    },
  };
}

// ─── Capacidades del navegador ────────────────────────────────────────────────

export type PushSupport = 'supported' | 'ios-needs-install' | 'unsupported';

export function pushSupport(): PushSupport {
  const ok =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  if (ok) return 'supported';
  // En iPhone/iPad, Web Push solo existe para apps añadidas a la pantalla de inicio.
  if (typeof navigator !== 'undefined' && isIOS() && !isStandalone()) return 'ios-needs-install';
  return 'unsupported';
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toWire(sub: PushSubscription): PushSubscriptionWire {
  const j = sub.toJSON();
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' },
  };
}

async function currentSubscription(http: PushHttp): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: b64urlToBytes(await http.vapidKey()),
  });
}

async function scheduleRequest(
  db: DietDB,
  sub: PushSubscription,
  prevKeys: Record<string, string>,
) {
  const today = toLocalDate(new Date());
  const [slots, settings] = await Promise.all([listCurrentSlots(db, today), getSettings(db)]);
  const { items, keys } = buildSchedule(slots, settings, prevKeys);
  const req: PushRegisterRequest = {
    subscription: toWire(sub),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    items,
  };
  return { req, keys };
}

// ─── Acciones ─────────────────────────────────────────────────────────────────

/** Activa los avisos en este dispositivo. Llamar desde un toque (pide permiso). */
export async function enablePush(db: DietDB, http: PushHttp): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Has bloqueado los avisos. Actívalos en los ajustes del navegador para esta app.'
        : 'No se han permitido los avisos.',
    );
  }
  const sub = await currentSubscription(http);
  const { req, keys } = await scheduleRequest(db, sub, (await db.push.get('me'))?.keys ?? {});
  const { deviceId, secret } = await http.register(req);
  await db.push.put({ id: 'me', deviceId, secret, endpoint: sub.endpoint, keys, skipsSent: [] });
  await sendSkips(db, http);
}

export async function disablePush(db: DietDB, http: PushHttp): Promise<void> {
  const row = await db.push.get('me');
  try {
    if (row) await http.remove(row);
  } catch {
    // Si el servidor no responde, se olvida igualmente en local.
  }
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  await db.push.delete('me');
}

/** Envía al servidor el horario actual (tras cambiar comidas o ajustes). */
export async function refreshSchedule(db: DietDB, http: PushHttp): Promise<void> {
  const row = await db.push.get('me');
  if (!row) return;
  const sub = await currentSubscription(http);
  const { req, keys } = await scheduleRequest(db, sub, row.keys);
  try {
    await http.update(row, req);
  } catch (err) {
    // El servidor olvidó el dispositivo (p. ej. la suscripción caducó): se registra de nuevo.
    if (err instanceof PushHttpError && err.status === 404) {
      const { deviceId, secret } = await http.register(req);
      await db.push.update('me', { deviceId, secret });
    } else {
      throw err;
    }
  }
  await db.push.update('me', { keys, endpoint: sub.endpoint });
}

/** Dice al servidor qué avisos de hoy ya no hacen falta (comidas ya registradas). */
export async function sendSkips(db: DietDB, http: PushHttp, now = new Date()): Promise<number> {
  const row = await db.push.get('me');
  if (!row) return 0;
  const date = toLocalDate(now);
  const { slots, entries } = await loadDay(db, date);
  const logged = slots.filter((s) => entries.has(s.id)).map((s) => s.id);
  const targets = [...logged];
  if (slots.length > 0 && logged.length === slots.length) targets.push(EOD);

  const sent = new Set(row.skipsSent);
  let n = 0;
  for (const t of targets) {
    const key = row.keys[t];
    if (!key || sent.has(`${date}|${key}`)) continue;
    await http.skip(row, { key, date });
    sent.add(`${date}|${key}`);
    n++;
  }
  if (n) await db.push.update('me', { skipsSent: [...sent].slice(-60) });
  return n;
}

export async function testPush(db: DietDB, http: PushHttp): Promise<void> {
  const row = await db.push.get('me');
  if (!row) throw new Error('Los avisos no están activados en este dispositivo.');
  await http.test(row);
}
