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

/** Hora HH:mm a partir de minutos desde medianoche (acotada a 00:00–23:59). */
export function minutesToTime(min: number): LocalTime {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Una comida planificada se puede registrar desde este margen antes de su hora. */
export const SLOT_OPENS_BEFORE_MIN = 30;

/** Hora a partir de la cual se puede registrar una comida de hoy ("13:30" para las 14:00). */
export function slotOpensAt(time: LocalTime): LocalTime {
  return minutesToTime(timeToMinutes(time) - SLOT_OPENS_BEFORE_MIN);
}
