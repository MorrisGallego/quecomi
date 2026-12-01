import { expect, test } from '@playwright/test';
import { TODAY, useEvening } from './clock';

test.beforeEach(async ({ page }) => {
  await useEvening(page);
});

const PHOTO = 'apps/web/public/pwa-192x192.png';

test('registrar una comida con foto y el día; se conserva al recargar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
  await expect(page.getByRole('img', { name: '0 de 5 comidas registradas' })).toBeVisible();

  await page.getByRole('link', { name: /Desayuno/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Escribe qué has comido');

  await dialog.getByLabel('Qué has comido').fill('Avena con fruta y café');
  await dialog.getByTestId('gallery-input').setInputFiles(PHOTO);
  await expect(dialog.getByRole('img', { name: 'Foto de Desayuno' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('img', { name: '1 de 5 comidas registradas' })).toBeVisible();
  const card = page.getByRole('link', { name: /Desayuno/ });
  await expect(card).toContainText('Avena con fruta y café');
  await expect(card.locator('img')).toBeVisible();

  await page.getByRole('checkbox', { name: 'Gimnasio' }).check({ force: true });
  await page.getByRole('radio', { name: '45 min' }).check({ force: true });
  await page.getByRole('radio', { name: 'Estrés: Bajo' }).check({ force: true });
  await page.getByLabel('Detalles (opcional)').fill('Pierna');
  await page.getByLabel('Detalles (opcional)').blur();

  await page.reload();
  await expect(page.getByRole('img', { name: '1 de 5 comidas registradas' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Desayuno/ }).locator('img')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Gimnasio' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '45 min' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Estrés: Bajo' })).toBeChecked();
  await expect(page.getByLabel('Detalles (opcional)')).toHaveValue('Pierna');
});

test('configurar comidas se refleja en el día y en el calendario', async ({ page }) => {
  await page.goto('/ajustes');
  await page.getByRole('link', { name: 'Añadir' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre').fill('Pre-entreno');
  await dialog.getByLabel('Hora').fill('18:30');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('link', { name: 'Hoy' }).click();
  await expect(page.getByRole('img', { name: '0 de 6 comidas registradas' })).toBeVisible();
  const names = await page.locator('main ul a span.font-medium').allTextContents();
  expect(names).toEqual(['Desayuno', 'Media mañana', 'Comida', 'Merienda', 'Pre-entreno', 'Cena']);

  // El calendario desplegable marca el día y permite saltar a otro.
  await page.getByRole('button', { name: 'Hoy' }).click();
  const cal = page.getByRole('region', { name: 'Calendario' });
  await expect(cal).toBeVisible();
  await expect(cal.locator('[aria-current="date"]')).toHaveCount(1);
  // Varios meses seguidos: el último es el actual.
  await cal
    .getByRole('group')
    .last()
    .getByRole('button', { name: /^1 de / })
    .click();
  await expect(page).toHaveURL(/\/dia\/\d{4}-\d{2}-01$/);
});

test('ver el historial y generar el PDF para la nutricionista', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('link', { name: /Comida/ })
    .first()
    .click();
  await page.getByRole('dialog').getByLabel('Qué has comido').fill('Lentejas');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();

  // El historial lista la toma; desde ahí se exporta.
  await page.getByRole('navigation').getByRole('link', { name: 'Historial' }).click();
  await expect(page.getByRole('region', { name: 'Hoy' })).toContainText('Lentejas');
  await page.getByRole('link', { name: 'Exportar' }).click();
  await expect(page.getByRole('dialog', { name: 'Exportar PDF' })).toBeVisible();
  await expect(page.getByText(/1 de 35 comidas/)).toBeVisible();
  await page.getByRole('button', { name: /Generar PDF/ }).click();
  await expect(page.getByText(/diario-comidas_.*\.pdf/)).toBeVisible({ timeout: 20_000 });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Descargar/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^diario-comidas_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.pdf$/,
  );
});

test('registrar algo fuera de horario y no poder abrir días futuros', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Añadir algo fuera de horario/ }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Qué ha sido (opcional)').fill('Café con amigos');
  await d.getByLabel('Hora').fill('17:15');
  await d.getByLabel('Qué has comido').fill('Café con leche y una galleta');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole('link', { name: /Café con amigos/ })).toContainText('Extra');
  await expect(page.getByRole('img', { name: '0 de 5 comidas registradas' })).toBeVisible();

  // Mañana no existe todavía: vuelve a hoy.
  const tomorrow = new Date(Date.parse(TODAY) + 86_400_000).toISOString().slice(0, 10);
  await page.goto(`/dia/${tomorrow}`);
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Día siguiente' })).toHaveCount(0);
});

test('el calendario carga meses anteriores al desplazarse hacia arriba', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Hoy' }).click();
  const cal = page.getByRole('region', { name: 'Calendario' });
  const months = cal.getByRole('group');
  const before = await months.count();
  // El mes actual está a la vista al abrir.
  await expect(cal.locator('[aria-current="date"]')).toBeInViewport();
  for (let i = 0; i < 4; i++) {
    await cal.locator('div.overflow-y-auto').evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(150);
  }
  await expect.poll(() => months.count()).toBeGreaterThan(before);
});

test('las comidas planificadas se abren 30 min antes de su hora', async ({ page }) => {
  // 09:00 UTC = 10:00 u 11:00 en Madrid: Comida (14:00) aún bloqueada.
  await page.clock.setSystemTime(new Date(`${TODAY}T09:00:00Z`));
  await page.goto('/');
  await expect(page.getByText('Podrás registrarla desde las 13:30')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Comida/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Desayuno/ })).toBeVisible();
});
