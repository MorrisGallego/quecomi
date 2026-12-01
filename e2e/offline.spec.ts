import { expect, test } from '@playwright/test';
import { useEvening } from './clock';

test.beforeEach(async ({ page }) => {
  await useEvening(page);
});

test('funciona sin conexión una vez instalada la caché', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Tras la primera visita, el service worker controla la página.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.goto('/ajustes');
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();

  await page.getByRole('link', { name: 'Hoy' }).click();
  await page.getByRole('link', { name: /Merienda/ }).click();
  await page.getByRole('dialog').getByLabel('Qué has comido').fill('Fruta (sin conexión)');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('img', { name: '1 de 5 comidas registradas' })).toBeVisible();

  await page.reload();
  await expect(page.getByText('Fruta (sin conexión)')).toBeVisible();
  await context.setOffline(false);
});
