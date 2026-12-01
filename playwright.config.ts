import { defineConfig, devices } from '@playwright/test';

/**
 * Tests de extremo a extremo sobre la app compilada (como en producción) y un
 * servidor de sincronización con la base de datos en memoria.
 *   bun run e2e
 */
const API_PORT = 8799;
const WEB_PORT = 5190;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'movil', use: { ...devices['Pixel 7'] } }],
  webServer: [
    {
      command: 'bun apps/server/src/index.ts',
      env: { PORT: String(API_PORT), DB_PATH: ':memory:', VAPID_SUBJECT: 'mailto:e2e@localhost' },
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: 'bun run --filter @diet/web build && bun run --filter @diet/web preview',
      env: { PREVIEW_PORT: String(WEB_PORT), API_TARGET: `http://localhost:${API_PORT}` },
      url: `http://localhost:${WEB_PORT}`,
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
