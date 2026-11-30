import { createApp } from './app';
import { openDb } from './db';
import { runDue, vapidKeys, webPushSender } from './push';

const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.DB_PATH ?? './data/diet.sqlite';
const quotaMb = Number(process.env.QUOTA_MB ?? 1024);
const vapidSubject = process.env.VAPID_SUBJECT ?? 'mailto:admin@localhost';

const db = openDb(dbPath);
const pushSender = webPushSender(vapidKeys(db), vapidSubject);
const app = createApp({ db, quotaBytes: quotaMb * 1024 * 1024, pushSender });

Bun.serve({
  port,
  // Solo se registra método, ruta, estado y tiempo: nunca cuerpos ni cabeceras.
  async fetch(req, server) {
    const t0 = performance.now();
    const res = await app.fetch(req, { ip: server.requestIP(req)?.address });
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

console.log(`Servidor escuchando en http://localhost:${port} (BD: ${dbPath})`);
