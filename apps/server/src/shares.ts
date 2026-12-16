import type { Database } from 'bun:sqlite';
import { OPAQUE_ID_RE, SHARE_LIMITS, type ShareCreateResponse } from '@diet/shared';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { randomToken, safeEqual, sha256 } from './security';
import { BadRequest } from './validate';

const DAY = 86_400_000;

// biome-ignore lint/suspicious/noExplicitAny: el entorno de Hono lo define app.ts
type AnyHono = Hono<any>;

/** Borra las copias caducadas. Devuelve cuántas se han borrado. */
export function purgeExpiredShares(db: Database, now = Date.now()): number {
  return db.query('DELETE FROM shares WHERE expires_at <= ?').run(now).changes;
}

/**
 * Enlaces para compartir: el dispositivo sube bytes ya cifrados y recibe un id
 * (que va en el enlace) y un secreto (para revocarlo). Leer solo necesita el id;
 * sin la clave del fragmento del enlace, lo leído no sirve de nada.
 */
export function shareRoutes(
  api: AnyHono,
  db: Database,
  opts: {
    now: () => number;
    /** Límite de intentos para crear (el endpoint no exige cuenta). */
    limited: (c: Context) => Response | null;
    /** Espacio total para todas las copias. */
    quotaBytes: number;
  },
) {
  const shareId = (c: Context) => {
    const id = c.req.param('id') ?? '';
    if (!OPAQUE_ID_RE.test(id)) throw new BadRequest('Id no válido');
    return id;
  };

  api.post('/shares', bodyLimit({ maxSize: SHARE_LIMITS.maxBytes }), async (c) => {
    const blocked = opts.limited(c);
    if (blocked) return blocked;
    const days = Number(c.req.query('days'));
    if (!(SHARE_LIMITS.expiryDays as readonly number[]).includes(days)) {
      throw new BadRequest('Duración no válida');
    }
    const data = new Uint8Array(await c.req.arrayBuffer());
    if (data.length < 29) throw new BadRequest('Contenido no válido');

    purgeExpiredShares(db, opts.now());
    const used =
      db
        .query<{ bytes: number }, []>('SELECT COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM shares')
        .get()?.bytes ?? 0;
    if (used + data.length > opts.quotaBytes) {
      return c.json({ error: 'No hay espacio para más enlaces ahora mismo.' }, 507);
    }

    const id = randomToken();
    const secret = randomToken();
    const expiresAt = opts.now() + days * DAY;
    db.query(
      'INSERT INTO shares (id, secret_hash, data, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).run(id, sha256(secret), data, opts.now(), expiresAt);
    const res: ShareCreateResponse = { id, secret, expiresAt };
    return c.json(res, 201);
  });

  api.get('/shares/:id', (c) => {
    const row = db
      .query<{ data: Uint8Array; expires_at: number }, [string, number]>(
        'SELECT data, expires_at FROM shares WHERE id = ? AND expires_at > ?',
      )
      .get(shareId(c), opts.now());
    // Caducado, revocado o inexistente: lo mismo para quien lo pide.
    if (!row) return c.json({ error: 'Este enlace ha caducado o ya no existe' }, 404);
    return c.body(row.data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/octet-stream',
      'X-Share-Expires-At': String(row.expires_at),
    });
  });

  api.delete('/shares/:id', (c) => {
    const id = shareId(c);
    const secret = c.req.header('X-Share-Secret') ?? '';
    const row = db
      .query<{ secret_hash: Uint8Array }, [string]>('SELECT secret_hash FROM shares WHERE id = ?')
      .get(id);
    // Si ya no existe (caducado o revocado antes), el resultado es el mismo.
    if (!row) return c.body(null, 204);
    if (!secret || !safeEqual(sha256(secret), row.secret_hash)) {
      return c.json({ error: 'No autorizado' }, 403);
    }
    db.query('DELETE FROM shares WHERE id = ?').run(id);
    return c.body(null, 204);
  });
}
