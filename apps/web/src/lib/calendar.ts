import type { LocalDate } from '@diet/shared';

/** Mes en formato YYYY-MM. */
export type YearMonth = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function isValidYearMonth(s: string | null | undefined): s is YearMonth {
  return !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function yearMonthOf(date: LocalDate): YearMonth {
  return date.slice(0, 7);
}

export function addMonths(ym: YearMonth, delta: number): YearMonth {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysInMonth(ym: YearMonth): number {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(y, m, 0).getDate();
}

export function monthRange(ym: YearMonth): { from: LocalDate; to: LocalDate } {
  return { from: `${ym}-01`, to: `${ym}-${pad(daysInMonth(ym))}` };
}

/**
 * Calendario con semanas que empiezan en lunes: `offset` es la columna (0–6)
 * del día 1 y `dates` todas las fechas del mes.
 */
export function monthGrid(ym: YearMonth): { offset: number; dates: LocalDate[] } {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7; // lunes = 0
  const dates: LocalDate[] = [];
  for (let d = 1; d <= daysInMonth(ym); d++) dates.push(`${ym}-${pad(d)}`);
  return { offset, dates };
}

const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

/** "noviembre de 2026" */
export function monthTitle(ym: YearMonth): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return monthFmt.format(new Date(y, m - 1, 1));
}
