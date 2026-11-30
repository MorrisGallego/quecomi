import type { Database } from 'bun:sqlite';
import {
  PUSH_LIMITS,
  type PushPayload,
  type PushRegisterResponse,
  type PushScheduleItem,
  type PushSubscriptionWire,
} from '@diet/shared';
import type { Context, Hono } from 'hono';
import { generateVAPIDKeys, sendNotification, WebPushError } from 'web-push';
import { randomToken, safeEqual, sha256 } from './security';
import { BadRequest, obj } from './validate';

// ─── Envío ────────────────────────────────────────────────────────────────────

export type SendResult = 'ok' | 'gone' | 'error';

export interface PushSender {
  readonly publicKey: string;
  send(sub: PushSubscriptionWire, payload: PushPayload): Promise<SendResult>;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/** Claves VAPID: se generan la primera vez y se guardan en la BD. */
export function vapidKeys(db: Database): VapidKeys {
  const row = db.query('SELECT value FROM meta WHERE key = ?').get('vapid') as {
    value: string;
  } | null;
  if (row) return JSON.parse(row.value);
  const keys = generateVAPIDKeys();
  db.query('INSERT INTO meta (key, value) VALUES (?, ?)').run('vapid', JSON.stringify(keys));
  return keys;
}

export function webPushSender(keys: VapidKeys, subject: string): PushSender {
  return {
    publicKey: keys.publicKey,
    async send(sub, payload) {
      try {
        await sendNotification(sub, JSON.stringify(payload), {
          vapidDetails: { subject, ...keys },
          TTL: 60 * 60,
          urgency: 'normal',
          timeout: 10_000,
        });
        return 'ok';
      } catch (err) {
        // 404/410: la suscripción ya no existe (app desinstalada o permiso retirado).
        if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
          return 'gone';
        }
        console.error(
          `[push] envío fallido: ${err instanceof WebPushError ? err.statusCode : 'red'}`,
        );
        return 'error';
      }
    },
  };
}

// ─── Programador ──────────────────────────────────────────────────────────────

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Fecha y minutos locales de un instante en una zona horaria. */
export function localNow(now: Date, tz: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function isValidTimezone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Margen para enviar un aviso atrasado (p. ej. tras reiniciar el servidor). */
const GRACE_MIN = 30;

interface DueRow {
  device_id: string;
  key: string;
  time: string;
  last_sent: string | null;
  skip_date: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  tz: string;
}

/** Envía los avisos que tocan ahora. Devuelve cuántos se enviaron. */
export async function runDue(db: Database, sender: PushSender, now = new Date()): Promise<number> {
  const rows = db
    .query<DueRow, []>(
      `SELECT i.device_id, i.key, i.time, i.last_sent, i.skip_date, d.endpoint, d.p256dh, d.auth, d.tz
       FROM push_items i JOIN push_devices d ON d.id = i.device_id`,
    )
    .all();
  const markSent = db.query('UPDATE push_items SET last_sent = ? WHERE device_id = ? AND key = ?');
  const gone = new Set<string>();
  let sent = 0;
  for (const r of rows) {
    if (gone.has(r.device_id)) continue;
    const { date, minutes } = localNow(now, r.tz);
    const late = minutes - toMinutes(r.time);
    if (late < 0 || late >= GRACE_MIN || r.last_sent === date || r.skip_date === date) continue;
    const result = await sender.send(
      { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
      { key: r.key, date },
    );
    if (result === 'gone') {
      gone.add(r.device_id);
      db.query('DELETE FROM push_devices WHERE id = ?').run(r.device_id);
    } else if (result === 'ok') {
      markSent.run(date, r.device_id, r.key);
      sent++;
    }
  }
  return sent;
}

// ─── Rutas ────────────────────────────────────────────────────────────────────

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function subscription(v: unknown): PushSubscriptionWire {
  const o = obj(v);
  const keys = obj(o.keys);
  let url: URL;
  try {
    url = new URL(String(o.endpoint));
  } catch {
    throw new BadRequest('Suscripción no válida');
  }
  if (url.protocol !== 'https:' || String(o.endpoint).length > 1024) {
    throw new BadRequest('Suscripción no válida');
  }
  const p256dh = String(keys.p256dh ?? '');
  const auth = String(keys.auth ?? '');
  if (!B64URL.test(p256dh) || p256dh.length > 128 || !B64URL.test(auth) || auth.length > 64) {
    throw new BadRequest('Suscripción no válida');
  }
  return { endpoint: url.toString(), keys: { p256dh, auth } };
}

function items(v: unknown): PushScheduleItem[] {
  if (!Array.isArray(v) || v.length > PUSH_LIMITS.maxItems)
    throw new BadRequest('Horario no válido');
  const seen = new Set<string>();
  return v.map((x) => {
    const o = obj(x);
    const key = String(o.key ?? '');
    const time = String(o.time ?? '');
    if (!PUSH_LIMITS.keyRe.test(key) || !TIME_RE.test(time) || seen.has(key)) {
      throw new BadRequest('Horario no válido');
    }
    seen.add(key);
    return { key, time };
  });
}

function timezone(v: unknown): string {
  const tz = String(v ?? '');
  if (tz.length > 64 || !isValidTimezone(tz)) throw new BadRequest('Zona horaria no válida');
  return tz;
}

// biome-ignore lint/suspicious/noExplicitAny: el entorno de Hono lo define app.ts
type AnyHono = Hono<any>;

export function pushRoutes(
  api: AnyHono,
  db: Database,
  sender: PushSender,
  opts: { now: () => number; limited: (c: Context) => Response | null },
) {
  const saveItems = (deviceId: string, list: PushScheduleItem[]) => {
    // Se conservan las marcas de envío y descarte de las claves que siguen existiendo.
    const prev = new Map(
      db
        .query<{ key: string; last_sent: string | null; skip_date: string | null }, [string]>(
          'SELECT key, last_sent, skip_date FROM push_items WHERE device_id = ?',
        )
        .all(deviceId)
        .map((r) => [r.key, r]),
    );
    db.query('DELETE FROM push_items WHERE device_id = ?').run(deviceId);
    const ins = db.query(
      'INSERT INTO push_items (device_id, key, time, last_sent, skip_date) VALUES (?, ?, ?, ?, ?)',
    );
    for (const it of list) {
      const p = prev.get(it.key);
      ins.run(deviceId, it.key, it.time, p?.last_sent ?? null, p?.skip_date ?? null);
    }
  };

  const device = (c: Context) => {
    const id = c.req.param('id') ?? '';
    const secret = c.req.header('X-Push-Secret') ?? '';
    const row = db
      .query<{ id: string; secret_hash: Uint8Array }, [string]>(
        'SELECT id, secret_hash FROM push_devices WHERE id = ?',
      )
      .get(id);
    if (!row || !secret || !safeEqual(sha256(secret), row.secret_hash)) return null;
    return row.id;
  };
  const notFound = (c: Context) => c.json({ error: 'Dispositivo no registrado' }, 404);

  api.get('/push/vapid', (c) => c.json({ publicKey: sender.publicKey }));

  api.post('/push/devices', async (c) => {
    const blocked = opts.limited(c);
    if (blocked) return blocked;
    const body = obj(await c.req.json());
    const sub = subscription(body.subscription);
    const tz = timezone(body.timezone);
    const list = items(body.items);
    const id = crypto.randomUUID();
    const secret = randomToken();
    db.transaction(() => {
      // Si la misma suscripción ya existía (reinstalación), se sustituye.
      db.query('DELETE FROM push_devices WHERE endpoint = ?').run(sub.endpoint);
      db.query(
        `INSERT INTO push_devices (id, secret_hash, endpoint, p256dh, auth, tz, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        sha256(secret),
        sub.endpoint,
        sub.keys.p256dh,
        sub.keys.auth,
        tz,
        opts.now(),
        opts.now(),
      );
      saveItems(id, list);
    })();
    const res: PushRegisterResponse = { deviceId: id, secret };
    return c.json(res, 201);
  });

  api.put('/push/devices/:id', async (c) => {
    const id = device(c);
    if (!id) return notFound(c);
    const body = obj(await c.req.json());
    const sub = subscription(body.subscription);
    const tz = timezone(body.timezone);
    const list = items(body.items);
    db.transaction(() => {
      db.query('DELETE FROM push_devices WHERE endpoint = ? AND id != ?').run(sub.endpoint, id);
      db.query(
        'UPDATE push_devices SET endpoint = ?, p256dh = ?, auth = ?, tz = ?, updated_at = ? WHERE id = ?',
      ).run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, tz, opts.now(), id);
      saveItems(id, list);
    })();
    return c.body(null, 204);
  });

  api.delete('/push/devices/:id', (c) => {
    const id = device(c);
    if (!id) return notFound(c);
    db.query('DELETE FROM push_devices WHERE id = ?').run(id);
    return c.body(null, 204);
  });

  api.post('/push/devices/:id/skip', async (c) => {
    const id = device(c);
    if (!id) return notFound(c);
    const body = obj(await c.req.json());
    const key = String(body.key ?? '');
    const date = String(body.date ?? '');
    if (!PUSH_LIMITS.keyRe.test(key) || !DATE_RE.test(date))
      throw new BadRequest('Datos no válidos');
    db.query('UPDATE push_items SET skip_date = ? WHERE device_id = ? AND key = ?').run(
      date,
      id,
      key,
    );
    return c.body(null, 204);
  });

  /** Aviso de prueba inmediato (botón "Probar aviso"). */
  api.post('/push/devices/:id/test', async (c) => {
    const id = device(c);
    if (!id) return notFound(c);
    const blocked = opts.limited(c);
    if (blocked) return blocked;
    const d = db
      .query<{ endpoint: string; p256dh: string; auth: string; tz: string }, [string]>(
        'SELECT endpoint, p256dh, auth, tz FROM push_devices WHERE id = ?',
      )
      .get(id);
    if (!d) return notFound(c);
    const result = await sender.send(
      { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
      { key: 'test', date: localNow(new Date(opts.now()), d.tz).date, test: true },
    );
    if (result === 'gone') {
      db.query('DELETE FROM push_devices WHERE id = ?').run(id);
      return notFound(c);
    }
    return result === 'ok' ? c.body(null, 204) : c.json({ error: 'No se pudo enviar' }, 502);
  });
}
