import { createApp } from './app';

const port = Number(process.env.PORT ?? 8787);
const app = createApp();

Bun.serve({ port, fetch: app.fetch });
console.log(`Servidor escuchando en http://localhost:${port}`);
