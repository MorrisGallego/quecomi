import { expect, type Page, test } from '@playwright/test';
import { useEvening } from './clock';

const USER = `e2e-${Date.now().toString(36)}`;
const PASS = 'una frase de prueba bastante larga';

async function createAccount(page: Page) {
  await page.goto('/ajustes/cuenta/crear');
  const d = page.getByRole('dialog');
  await d.getByLabel('Usuario').fill(USER);
  await d.getByLabel('Contraseña', { exact: true }).fill(PASS);
  await d.getByLabel('Repite la contraseña').fill(PASS);
  await d.getByRole('button', { name: 'Crear cuenta' }).click();
  const key = d.getByLabel('Clave de recuperación');
  await expect(key).toHaveText(/^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/, { timeout: 30_000 });
  const recoveryKey = (await key.textContent()) ?? '';
  await d.getByLabel('La he guardado en un lugar seguro').check();
  await d.getByRole('button', { name: 'Continuar' }).click();
  await expect(d).toBeHidden();
  return recoveryKey;
}

async function signIn(page: Page) {
  await page.goto('/ajustes/cuenta/entrar');
  const d = page.getByRole('dialog');
  await d.getByLabel('Usuario').fill(USER);
  await d.getByLabel('Contraseña').fill(PASS);
  await d.getByRole('button', { name: 'Entrar' }).click();
  await expect(d).toBeHidden({ timeout: 30_000 });
}

async function logMeal(page: Page, slot: string, text: string) {
  await page.goto('/');
  await page.getByRole('link', { name: new RegExp(slot) }).click();
  await page.getByRole('dialog').getByLabel('Qué has comido').fill(text);
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('dos dispositivos con la misma cuenta se sincronizan', async ({ browser }, info) => {
  const a = await browser.newContext(info.project.use);
  const b = await browser.newContext(info.project.use);
  const pa = await a.newPage();
  const pb = await b.newPage();
  await useEvening(pa);
  await useEvening(pb);

  await createAccount(pa);
  await logMeal(pa, 'Desayuno', 'Tostada desde A');
  // El gestor sube los cambios ~2 s después de guardar.
  await pa.goto('/ajustes');
  await expect(pa.getByRole('status').filter({ hasText: /Sincronizado/ })).toBeVisible({
    timeout: 20_000,
  });

  // B ya tenía algo registrado antes de enlazarse.
  await logMeal(pb, 'Cena', 'Sopa desde B');
  await signIn(pb);
  await pb.goto('/');
  await expect(pb.getByText('Tostada desde A')).toBeVisible({ timeout: 20_000 });
  await expect(pb.getByText('Sopa desde B')).toBeVisible();
  // Sin comidas duplicadas tras la fusión.
  await expect(pb.getByRole('img', { name: '2 de 5 comidas registradas' })).toBeVisible();

  // Lo de B llega a A al volver a la app.
  await pa.goto('/');
  await expect(pa.getByText('Sopa desde B')).toBeVisible({ timeout: 20_000 });

  // Contraseña incorrecta en un tercer dispositivo.
  const c = await browser.newContext(info.project.use);
  const pc = await c.newPage();
  await useEvening(pc);
  await pc.goto('/ajustes/cuenta/entrar');
  await pc.getByRole('dialog').getByLabel('Usuario').fill(USER);
  await pc.getByRole('dialog').getByLabel('Contraseña').fill('no es esta');
  await pc.getByRole('dialog').getByRole('button', { name: 'Entrar' }).click();
  await expect(pc.getByRole('dialog').getByRole('alert')).toContainText('incorrectos', {
    timeout: 30_000,
  });

  await Promise.all([a.close(), b.close(), c.close()]);
});
