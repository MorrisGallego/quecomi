import type { LocalDate } from '@diet/shared';

const fmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export function parseLocalDate(date: LocalDate): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

export function isValidLocalDate(date: string | undefined): date is LocalDate {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = parseLocalDate(date);
  return !Number.isNaN(d.getTime()) && d.getDate() === Number(date.slice(8));
}

/** "lunes, 30 de noviembre" */
export function longDate(date: LocalDate): string {
  return fmt.format(parseLocalDate(date));
}

const shortFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** "Hoy", "Ayer" o la fecha corta con mayúscula ("Mié, 25 nov"), para que quepa en la cabecera. */
export function dayTitle(date: LocalDate, today: LocalDate, yesterday: LocalDate) {
  if (date === today) return 'Hoy';
  if (date === yesterday) return 'Ayer';
  const s = shortFmt.format(parseLocalDate(date)).replace(/\./g, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const rtf = new Intl.RelativeTimeFormat('es-ES', { numeric: 'auto' });

/**
 * Subtítulo de la cabecera. Con "Hoy" o "Ayer" en el título, la fecha completa;
 * si el título ya es una fecha, cuánto hace ("hace 3 días") para no repetirla.
 * Si es de otro año, se añade el año.
 */
export function daySubtitle(date: LocalDate, today: LocalDate): string {
  const d = parseLocalDate(date);
  const t = parseLocalDate(today);
  const days = Math.round((t.getTime() - d.getTime()) / 86_400_000);
  if (days <= 1) return longDate(date);
  const ago =
    days < 14
      ? rtf.format(-days, 'day')
      : days < 60
        ? rtf.format(-Math.round(days / 7), 'week')
        : rtf.format(-Math.round(days / 30), 'month');
  return d.getFullYear() === t.getFullYear() ? ago : `${d.getFullYear()} · ${ago}`;
}
