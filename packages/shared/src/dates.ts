import type { LocalDate, LocalTime } from './model';

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha local (no UTC) de un instante, en formato YYYY-MM-DD. */
export function toLocalDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Minutos desde medianoche para una hora HH:mm. */
export function timeToMinutes(t: LocalTime): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!m) throw new Error(`Hora no válida: ${t}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Suma días a una fecha local. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return toLocalDate(new Date(y, m - 1, d + days));
}
