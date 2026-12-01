import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { useEvening } from './clock';

test.beforeEach(async ({ page }) => {
  await useEvening(page);
});

/** Violaciones de accesibilidad graves (WCAG 2.x A/AA). */
async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const scheme of ['light', 'dark'] as const) {
  for (const path of ['/', '/historial', '/historial/exportar', '/ajustes']) {
    test(`accesibilidad (${scheme}): ${path}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  }
}

test('accesibilidad: calendario, editor de comida y de cuenta', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Hoy' }).click();
  await expect(page.getByRole('region', { name: 'Calendario' })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('link', { name: /Desayuno/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.goto('/ajustes/cuenta/crear');
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test('cabeceras de seguridad y sin violaciones de la CSP', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));

  const res = await page.goto('/');
  const headers = res?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');

  for (const path of ['/historial/exportar', '/ajustes', '/ajustes/cuenta/crear']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
  }
  expect(problems.filter((p) => /Content Security Policy|Refused/i.test(p))).toEqual([]);
  expect(problems).toEqual([]);
});
