import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

export function createApp() {
  const app = new Hono();

  app.use(secureHeaders());

  app.get('/health', (c) => c.json({ ok: true }));

  return app;
}
