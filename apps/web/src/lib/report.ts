import {
  addDays,
  type DayLog,
  type LocalDate,
  type LocalTime,
  type Scale1to5,
  STRESS_SCALE,
  scaleText,
  slotsForDay,
  WORKLOAD_SCALE,
} from '@diet/shared';
import type { DietDB } from '../db/db';
import { emptyDayLog } from '../db/repo';

export interface ReportOptions {
  photos: boolean;
  exercise: boolean;
  wellbeing: boolean;
  notes: boolean;
}

export const DEFAULT_REPORT_OPTIONS: ReportOptions = {
  photos: true,
  exercise: true,
  wellbeing: true,
  notes: true,
};

export interface ReportMeal {
  slotName: string;
  time: LocalTime;
  /** Sin registrar si no hay descripción ni foto. */
  logged: boolean;
  description: string;
  photoId?: string;
}

export interface ReportDay {
  date: LocalDate;
  meals: ReportMeal[];
  done: number;
  total: number;
  gym?: boolean;
  exercise?: string;
  exerciseMinutes?: number;
  stress?: Scale1to5;
  workload?: Scale1to5;
  notes?: string;
}

export interface Report {
  from: LocalDate;
  to: LocalDate;
  options: ReportOptions;
  days: ReportDay[];
  totals: {
    meals: number;
    expected: number;
    photos: number;
    completeDays: number;
    gymDays: number;
    avgStress?: number;
    avgWorkload?: number;
  };
}

export function datesBetween(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Datos del informe para la nutricionista. Incluye todos los días del rango, también los vacíos. */
export async function buildReport(
  db: DietDB,
  from: LocalDate,
  to: LocalDate,
  options: ReportOptions,
): Promise<Report> {
  if (from > to) throw new Error('La fecha de inicio es posterior a la de fin.');

  const [slots, entries, logs] = await Promise.all([
    db.slots.toArray(),
    db.entries.where('date').between(from, to, true, true).toArray(),
    db.dayLogs.where('date').between(from, to, true, true).toArray(),
  ]);
  const byDate = new Map<LocalDate, Map<string, (typeof entries)[number]>>();
  for (const e of entries) {
    if (e.deleted) continue;
    const m = byDate.get(e.date) ?? new Map();
    m.set(e.slotId, e);
    byDate.set(e.date, m);
  }
  const logByDate = new Map(logs.map((l) => [l.date, l]));

  const days: ReportDay[] = datesBetween(from, to).map((date) => {
    const dayEntries = byDate.get(date) ?? new Map();
    const log: DayLog = logByDate.get(date) ?? emptyDayLog(date);
    const meals: ReportMeal[] = slotsForDay(slots, date, new Set(dayEntries.keys())).map((s) => {
      const e = dayEntries.get(s.id);
      return {
        slotName: s.name,
        time: s.time,
        logged: !!e,
        description: e?.description ?? '',
        photoId: options.photos ? e?.photoId : undefined,
      };
    });
    return {
      date,
      meals,
      done: meals.filter((m) => m.logged).length,
      total: meals.length,
      ...(options.exercise && {
        gym: log.gym,
        exercise: log.exercise.trim() || undefined,
        exerciseMinutes: log.exerciseMinutes,
      }),
      ...(options.wellbeing && { stress: log.stress, workload: log.workload }),
      ...(options.notes && { notes: log.notes.trim() || undefined }),
    };
  });

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
  return {
    from,
    to,
    options,
    days,
    totals: {
      meals: days.reduce((n, d) => n + d.done, 0),
      expected: days.reduce((n, d) => n + d.total, 0),
      photos: days.reduce((n, d) => n + d.meals.filter((m) => m.photoId).length, 0),
      completeDays: days.filter((d) => d.total > 0 && d.done === d.total).length,
      gymDays: days.filter((d) => d.gym).length,
      avgStress: avg(days.flatMap((d) => (d.stress ? [d.stress] : []))),
      avgWorkload: avg(days.flatMap((d) => (d.workload ? [d.workload] : []))),
    },
  };
}

/** Línea de resumen del día: "Gimnasio · Pierna (45 min) · Estrés 2/5 (bajo) · Trabajo 4/5 (intenso)". */
export function dayDetails(d: ReportDay): string[] {
  const parts: string[] = [];
  if (d.gym) parts.push('Gimnasio');
  if (d.exercise || d.exerciseMinutes) {
    const mins = d.exerciseMinutes ? `${d.exerciseMinutes} min` : '';
    parts.push(d.exercise ? `${d.exercise}${mins ? ` (${mins})` : ''}` : `Ejercicio ${mins}`);
  }
  const level = (s: string) => s.toLocaleLowerCase('es');
  if (d.stress) parts.push(`Estrés ${d.stress}/5 (${level(scaleText(STRESS_SCALE, d.stress))})`);
  if (d.workload) {
    parts.push(`Trabajo ${d.workload}/5 (${level(scaleText(WORKLOAD_SCALE, d.workload))})`);
  }
  return parts;
}

export function reportFileName(r: Pick<Report, 'from' | 'to'>): string {
  return `diario-comidas_${r.from}_${r.to}.pdf`;
}
