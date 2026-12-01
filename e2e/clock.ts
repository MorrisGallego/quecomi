import type { Page } from '@playwright/test';

/**
 * Las comidas planificadas solo se pueden registrar desde 30 min antes de su
 * hora. Para que los tests no dependan de la hora real, el navegador cree que
 * son las 20:30 UTC del día actual (21:30 o 22:30 en Madrid): todas abiertas.
 */
const now = new Date();
export const EVENING = new Date(
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 20, 30),
);
/** "Hoy" para la app con esa hora (la fecha UTC coincide con la de Madrid a esa hora). */
export const TODAY = EVENING.toISOString().slice(0, 10);

export async function useEvening(page: Page): Promise<void> {
  await page.clock.setSystemTime(EVENING);
}
