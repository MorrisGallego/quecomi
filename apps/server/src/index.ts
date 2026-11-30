import { createApp } from './app';
import { openDb } from './db';

const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.DB_PATH ?? './data/diet.sqlite';
const quotaMb = Number(process.env.QUOTA_MB ?? 1024);

const app = createApp({ db: openDb(dbPath), quotaBytes: quotaMb * 1024 * 1024 });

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
console.log(`Servidor escuchando en http://localhost:${port} (BD: ${dbPath})`);
