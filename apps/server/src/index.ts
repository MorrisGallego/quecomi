import { createApp } from './app';
import { openDb } from './db';
import { runDue, vapidKeys, webPushSender } from './push';
import { purgeExpiredShares } from './shares';

const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.DB_PATH ?? './data/diet.sqlite';
const quotaMb = Number(process.env.QUOTA_MB ?? 1024);
const shareQuotaMb = Number(process.env.SHARE_QUOTA_MB ?? 2048);
const vapidSubject = process.env.VAPID_SUBJECT ?? 'mailto:admin@localhost';
/** Detrás de un proxy (Caddy), la IP real llega en X-Forwarded-For. */
const trustProxy = process.env.TRUST_PROXY === '1';

function clientIp(req: Request, direct: string | undefined): string | undefined {
  if (!trustProxy) return direct;
  // El último valor es el que añadió nuestro proxy (los anteriores los controla el cliente).
  const xff = req.headers.get('x-forwarded-for');
  return xff?.split(',').at(-1)?.trim() || direct;
}

const db = openDb(dbPath);
const pushSender = webPushSender(vapidKeys(db), vapidSubject);
const app = createApp({
  db,
  quotaBytes: quotaMb * 1024 * 1024,
  shareQuotaBytes: shareQuotaMb * 1024 * 1024,
  pushSender,
});

Bun.serve({
  port,
  // Solo se registra método, ruta, estado y tiempo: nunca cuerpos ni cabeceras.
  async fetch(req, server) {
    const t0 = performance.now();
    const res = await app.fetch(req, { ip: clientIp(req, server.requestIP(req)?.address) });
    const path = new URL(req.url).pathname;
    console.log(`${req.method} ${path} ${res.status} ${Math.round(performance.now() - t0)}ms`);
    return res;
  },
});

// Programador de recordatorios: revisa cada 30 s qué avisos tocan en la hora local de cada dispositivo.
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    const n = await runDue(db, pushSender);
    if (n) console.log(`[push] ${n} aviso(s) enviados`);
  } catch (err) {
    console.error('[push] error en el programador', err);
  } finally {
    running = false;
  }
}, 30_000);

// Los enlaces compartidos caducados se borran cada hora (y al crear uno nuevo).
setInterval(() => {
  const n = purgeExpiredShares(db);
  if (n) console.log(`[shares] ${n} enlace(s) caducados borrados`);
}, 60 * 60_000);

console.log(`Servidor escuchando en http://localhost:${port} (BD: ${dbPath})`);
