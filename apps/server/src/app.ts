import type { Database } from 'bun:sqlite';
import {
  type KeyBundleWire,
  LIMITS,
  OPAQUE_ID_RE,
  type PreloginResponse,
  type PullResponse,
  type PushResponse,
  type SessionResponse,
} from '@diet/shared';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { openDb, serverSecret } from './db';
import { type PushSender, pushRoutes, vapidKeys, webPushSender } from './push';
import { decoySalt, RateLimiter, randomToken, safeEqual, sha256 } from './security';
import { shareRoutes } from './shares';
import * as v from './validate';
import { BadRequest } from './validate';

export interface AppOptions {
  db?: Database;
  now?: () => number;
  /** Espacio máximo por cuenta (registros + fotos cifrados). */
  quotaBytes?: number;
  sessionTtlMs?: number;
  authRateLimit?: { max: number; windowMs: number };
  /** Envío de notificaciones (en tests, uno falso). Por defecto Web Push con VAPID. */
  pushSender?: PushSender;
  /** Espacio total para los enlaces compartidos. */
  shareQuotaBytes?: number;
  /** Enlaces que se pueden crear por IP en la ventana. */
  shareRateLimit?: { max: number; windowMs: number };
}

interface UserRow {
  id: string;
  username: string;
  kdf: string;
  salt: string;
  wrapped_dek: string;
  wrapped_dek_recovery: string;
  auth_hash: Uint8Array;
  recovery_auth_hash: Uint8Array;
  rev: number;
}

type Env = { Bindings: { ip?: string }; Variables: { userId: string } };

const DEFAULT_KDF = { alg: 'argon2id', m: 65536, t: 3, p: 1 } as const;
const DAY = 86_400_000;

export function createApp(opts: AppOptions = {}) {
  const db = opts.db ?? openDb(':memory:');
  const now = opts.now ?? Date.now;
  const quota = opts.quotaBytes ?? 1024 ** 3;
  const ttl = opts.sessionTtlMs ?? 90 * DAY;
  const secret = serverSecret(db);
  const rl = opts.authRateLimit ?? { max: 20, windowMs: 15 * 60_000 };
  const ipLimiter = new RateLimiter(rl.max * 3, rl.windowMs, now);
  const userLimiter = new RateLimiter(rl.max, rl.windowMs, now);
  const srl = opts.shareRateLimit ?? { max: 20, windowMs: 60 * 60_000 };
  const shareLimiter = new RateLimiter(srl.max, srl.windowMs, now);

  const q = {
    userByName: db.query<UserRow, [string]>('SELECT * FROM users WHERE username = ?'),
    userById: db.query<UserRow, [string]>('SELECT * FROM users WHERE id = ?'),
    session: db.query<{ user_id: string; expires_at: number }, [Uint8Array]>(
      'SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
    ),
    usage: db.query<{ bytes: number }, [string, string]>(
      `SELECT COALESCE((SELECT SUM(LENGTH(data)) FROM records WHERE user_id = ?), 0)
            + COALESCE((SELECT SUM(LENGTH(data)) FROM blobs WHERE user_id = ?), 0) AS bytes`,
    ),
  };

  const app = new Hono<Env>();
  app.use(secureHeaders());
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    if (err instanceof SyntaxError) return c.json({ error: 'JSON no válido' }, 400);
    console.error(`[error] ${c.req.method} ${c.req.path}: ${err.name}`);
    return c.json({ error: 'Error interno' }, 500);
  });

  const api = new Hono<Env>();

  api.get('/health', (c) => c.json({ ok: true }));

  // ─── Utilidades ────────────────────────────────────────────────────────────

  const limited = (c: Context<Env>, ...keys: string[]) => {
    const ip = c.env?.ip ?? 'unknown';
    let wait = ipLimiter.hit(`ip|${ip}`);
    for (const k of keys) wait = Math.max(wait, userLimiter.hit(k));
    if (!wait) return null;
    c.header('Retry-After', String(wait));
    return c.json({ error: 'Demasiados intentos. Espera un poco.' }, 429);
  };

  const newSession = (userId: string) => {
    const token = randomToken();
    db.query(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).run(sha256(token), userId, now(), now() + ttl);
    return token;
  };

  const bundleOf = (u: UserRow): KeyBundleWire => ({
    kdf: JSON.parse(u.kdf),
    salt: u.salt,
    wrappedDek: u.wrapped_dek,
    wrappedDekRecovery: u.wrapped_dek_recovery,
  });

  const invalidCredentials = (c: Context<Env>) =>
    c.json({ error: 'Usuario o contraseña incorrectos' }, 401);

  // ─── Autenticación ─────────────────────────────────────────────────────────

  api.post('/auth/prelogin', async (c) => {
    const body = v.obj(await c.req.json());
    const username = v.username(body.username);
    const blocked = limited(c);
    if (blocked) return blocked;
    const u = q.userByName.get(username);
    const res: PreloginResponse = u
      ? { kdf: JSON.parse(u.kdf), salt: u.salt }
      : { kdf: DEFAULT_KDF, salt: decoySalt(secret, username) };
    return c.json(res);
  });

  api.post('/auth/register', async (c) => {
    const body = v.obj(await c.req.json());
    const username = v.username(body.username);
    const authKey = v.key32(body.authKey, 'authKey');
    const recoveryAuthKey = v.key32(body.recoveryAuthKey, 'recoveryAuthKey');
    const bundle = v.bundle(body.bundle);
    const blocked = limited(c);
    if (blocked) return blocked;
    if (q.userByName.get(username)) {
      return c.json({ error: 'Ese nombre de usuario ya existe' }, 409);
    }
    const id = crypto.randomUUID();
    db.query(
      `INSERT INTO users (id, username, kdf, salt, wrapped_dek, wrapped_dek_recovery,
                          auth_hash, recovery_auth_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      username,
      JSON.stringify(bundle.kdf),
      bundle.salt,
      bundle.wrappedDek,
      bundle.wrappedDekRecovery,
      sha256(authKey),
      sha256(recoveryAuthKey),
      now(),
    );
    const res: SessionResponse = { token: newSession(id), bundle };
    return c.json(res, 201);
  });

  api.post('/auth/login', async (c) => {
    const body = v.obj(await c.req.json());
    const username = v.username(body.username);
    const authKey = v.key32(body.authKey, 'authKey');
    const blocked = limited(c, `login|${username}`);
    if (blocked) return blocked;
    const u = q.userByName.get(username);
    // Se compara siempre para no revelar por tiempo si el usuario existe.
    const expected = u?.auth_hash ?? sha256('no-user');
    if (!safeEqual(sha256(authKey), expected) || !u) return invalidCredentials(c);
    const res: SessionResponse = { token: newSession(u.id), bundle: bundleOf(u) };
    return c.json(res);
  });

  const recoveryUser = async (c: Context<Env>) => {
    const body = v.obj(await c.req.json());
    const username = v.username(body.username);
    const recoveryAuthKey = v.key32(body.recoveryAuthKey, 'recoveryAuthKey');
    const blocked = limited(c, `recovery|${username}`);
    if (blocked) return { blocked };
    const u = q.userByName.get(username);
    const expected = u?.recovery_auth_hash ?? sha256('no-user');
    if (!safeEqual(sha256(recoveryAuthKey), expected) || !u) {
      return { blocked: c.json({ error: 'Usuario o clave de recuperación incorrectos' }, 401) };
    }
    return { user: u, body };
  };

  api.post('/auth/recovery-bundle', async (c) => {
    const r = await recoveryUser(c);
    if (r.blocked) return r.blocked;
    return c.json({ bundle: bundleOf(r.user) });
  });

  api.post('/auth/recover', async (c) => {
    const r = await recoveryUser(c);
    if (r.blocked) return r.blocked;
    const newAuthKey = v.key32(r.body.newAuthKey, 'newAuthKey');
    const kdf = v.kdf(r.body.kdf);
    const salt = v.b64(r.body.salt, 'salt', { min: 22, max: 64 });
    const wrappedDek = v.b64(r.body.wrappedDek, 'wrappedDek', { min: 40, max: 200 });
    db.transaction(() => {
      db.query(
        'UPDATE users SET auth_hash = ?, kdf = ?, salt = ?, wrapped_dek = ? WHERE id = ?',
      ).run(sha256(newAuthKey), JSON.stringify(kdf), salt, wrappedDek, r.user.id);
      // Contraseña restablecida: se cierran todas las sesiones abiertas.
      db.query('DELETE FROM sessions WHERE user_id = ?').run(r.user.id);
    })();
    const u = q.userById.get(r.user.id) as UserRow;
    const res: SessionResponse = { token: newSession(u.id), bundle: bundleOf(u) };
    return c.json(res);
  });

  // ─── Notificaciones push (sin cuenta) ─────────────────────────────────────

  const pushSender =
    opts.pushSender ??
    webPushSender(vapidKeys(db), process.env.VAPID_SUBJECT ?? 'mailto:admin@localhost');
  pushRoutes(api, db, pushSender, { now, limited: (c) => limited(c as Context<Env>) });

  // ─── Enlaces para compartir (sin cuenta) ───────────────────────────────────

  shareRoutes(api, db, {
    now,
    quotaBytes: opts.shareQuotaBytes ?? 2 * 1024 ** 3,
    limited: (c) => {
      const wait = shareLimiter.hit(`share|${c.env?.ip ?? 'unknown'}`);
      if (!wait) return null;
      c.header('Retry-After', String(wait));
      return c.json({ error: 'Has creado demasiados enlaces. Espera un poco.' }, 429);
    },
  });

  // ─── Rutas autenticadas ────────────────────────────────────────────────────

  const authed = new Hono<Env>();
  authed.use('*', async (c, next) => {
    const h = c.req.header('Authorization') ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token || token.length > 128) return c.json({ error: 'Sesión no válida' }, 401);
    const hash = sha256(token);
    const s = q.session.get(hash);
    if (!s || s.expires_at <= now()) {
      if (s) db.query('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return c.json({ error: 'Sesión caducada' }, 401);
    }
    // Caducidad deslizante, actualizada como mucho una vez al día.
    if (s.expires_at - now() < ttl - DAY) {
      db.query('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(now() + ttl, hash);
    }
    c.set('userId', s.user_id);
    await next();
  });

  const currentUser = (c: Context<Env>) => q.userById.get(c.get('userId')) as UserRow;

  authed.post('/auth/logout', (c) => {
    const token = (c.req.header('Authorization') ?? '').slice(7);
    db.query('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    return c.body(null, 204);
  });

  authed.post('/auth/change-password', async (c) => {
    const body = v.obj(await c.req.json());
    const u = currentUser(c);
    const blocked = limited(c, `login|${u.username}`);
    if (blocked) return blocked;
    if (!safeEqual(sha256(v.key32(body.authKey, 'authKey')), u.auth_hash)) {
      return c.json({ error: 'La contraseña actual no es correcta' }, 403);
    }
    const newAuthKey = v.key32(body.newAuthKey, 'newAuthKey');
    const kdf = v.kdf(body.kdf);
    const salt = v.b64(body.salt, 'salt', { min: 22, max: 64 });
    const wrappedDek = v.b64(body.wrappedDek, 'wrappedDek', { min: 40, max: 200 });
    const token = (c.req.header('Authorization') ?? '').slice(7);
    db.transaction(() => {
      db.query(
        'UPDATE users SET auth_hash = ?, kdf = ?, salt = ?, wrapped_dek = ? WHERE id = ?',
      ).run(sha256(newAuthKey), JSON.stringify(kdf), salt, wrappedDek, u.id);
      // Se cierran las demás sesiones; la actual sigue abierta.
      db.query('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
        u.id,
        sha256(token),
      );
    })();
    return c.json({ bundle: bundleOf(currentUser(c)) });
  });

  authed.post('/account/delete', async (c) => {
    const body = v.obj(await c.req.json());
    const u = currentUser(c);
    if (!safeEqual(sha256(v.key32(body.authKey, 'authKey')), u.auth_hash)) {
      return c.json({ error: 'La contraseña no es correcta' }, 403);
    }
    db.query('DELETE FROM users WHERE id = ?').run(u.id);
    return c.body(null, 204);
  });

  // ─── Sincronización ────────────────────────────────────────────────────────

  authed.get('/sync', (c) => {
    const userId = c.get('userId');
    const since = Number(c.req.query('since') ?? 0);
    const limit = Math.min(
      Number(c.req.query('limit') ?? LIMITS.maxPullRecords),
      LIMITS.maxPullRecords,
    );
    if (!Number.isInteger(since) || since < 0 || !Number.isInteger(limit) || limit < 1) {
      throw new BadRequest('Parámetros no válidos');
    }
    const rows = db
      .query<{ id: string; rev: number; data: Uint8Array }, [string, number, number]>(
        'SELECT id, rev, data FROM records WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?',
      )
      .all(userId, since, limit + 1);
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const res: PullResponse = {
      records: page.map((r) => ({
        id: r.id,
        rev: r.rev,
        data: Buffer.from(r.data).toString('base64url'),
      })),
      rev: more ? (page.at(-1)?.rev ?? since) : currentUser(c).rev,
      more,
    };
    return c.json(res);
  });

  authed.post('/sync', bodyLimit({ maxSize: 25 * 1024 * 1024 }), async (c) => {
    const userId = c.get('userId');
    const body = v.obj(await c.req.json());
    if (!Array.isArray(body.records) || body.records.length > LIMITS.maxPushRecords) {
      throw new BadRequest(`Envía entre 0 y ${LIMITS.maxPushRecords} registros`);
    }
    const records = body.records.map((r) => {
      const o = v.obj(r);
      if (typeof o.id !== 'string' || !OPAQUE_ID_RE.test(o.id))
        throw new BadRequest('Id no válido');
      return {
        id: o.id,
        data: Buffer.from(
          v.b64(o.data, 'data', { min: 40, max: LIMITS.maxRecordChars }),
          'base64url',
        ),
      };
    });
    const incoming = records.reduce((n, r) => n + r.data.length, 0);
    if ((q.usage.get(userId, userId)?.bytes ?? 0) + incoming > quota) {
      return c.json({ error: 'Has superado el espacio disponible' }, 413);
    }
    const rev = db.transaction(() => {
      let cur = (q.userById.get(userId) as UserRow).rev;
      const upsert = db.query(
        `INSERT INTO records (user_id, id, rev, data) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, id) DO UPDATE SET rev = excluded.rev, data = excluded.data`,
      );
      for (const r of records) upsert.run(userId, r.id, ++cur, r.data);
      db.query('UPDATE users SET rev = ? WHERE id = ?').run(cur, userId);
      return cur;
    })();
    const res: PushResponse = { rev };
    return c.json(res);
  });

  const blobId = (c: Context<Env>) => {
    const id = c.req.param('id') ?? '';
    if (!OPAQUE_ID_RE.test(id)) throw new BadRequest('Id no válido');
    return id;
  };

  authed.put('/blobs/:id', bodyLimit({ maxSize: LIMITS.maxBlobBytes }), async (c) => {
    const userId = c.get('userId');
    const id = blobId(c);
    const data = new Uint8Array(await c.req.arrayBuffer());
    if (data.length < 29) throw new BadRequest('Contenido no válido');
    if ((q.usage.get(userId, userId)?.bytes ?? 0) + data.length > quota) {
      return c.json({ error: 'Has superado el espacio disponible' }, 413);
    }
    db.query(
      `INSERT INTO blobs (user_id, id, data) VALUES (?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data`,
    ).run(userId, id, data);
    return c.body(null, 204);
  });

  authed.get('/blobs/:id', (c) => {
    const row = db
      .query<{ data: Uint8Array }, [string, string]>(
        'SELECT data FROM blobs WHERE user_id = ? AND id = ?',
      )
      .get(c.get('userId'), blobId(c));
    if (!row) return c.json({ error: 'No encontrado' }, 404);
    return c.body(row.data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/octet-stream',
    });
  });

  authed.delete('/blobs/:id', (c) => {
    db.query('DELETE FROM blobs WHERE user_id = ? AND id = ?').run(c.get('userId'), blobId(c));
    return c.body(null, 204);
  });

  authed.get('/account', (c) => {
    const u = currentUser(c);
    return c.json({
      username: u.username,
      rev: u.rev,
      usedBytes: q.usage.get(u.id, u.id)?.bytes ?? 0,
      quotaBytes: quota,
    });
  });

  api.route('/', authed);
  app.route('/api', api);
  app.notFound((c) => c.json({ error: 'No encontrado' }, 404));
  return app;
}
