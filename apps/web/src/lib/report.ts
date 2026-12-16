import {
  type Activity,
  activityNames,
  addDays,
  type DayLog,
  dayActivities,
  formatMinutes,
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
  /** Comida configurada, o `extra:<id>` en los registros extraordinarios. */
  slotId: string;
  slotName: string;
  time: LocalTime;
  /** Sin registrar si no hay descripción ni foto. */
  logged: boolean;
  description: string;
  photoId?: string;
  /** Registro extraordinario (fuera de las comidas configuradas). */
  extra?: boolean;
  /** Comida hecha fuera de casa. */
  ateOut?: boolean;
}

export interface ReportDay {
  date: LocalDate;
  meals: ReportMeal[];
  done: number;
  total: number;
  activities?: Activity[];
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
    /** Tomas hechas fuera de casa. */
    ateOut: number;
    completeDays: number;
    /** Días con actividad física. */
    activeDays: number;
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
    const slotMeals: ReportMeal[] = slotsForDay(slots, date, new Set(dayEntries.keys())).map(
      (s) => {
        const e = dayEntries.get(s.id);
        return {
          slotId: s.id,
          slotName: s.name,
          time: s.time,
          logged: !!e,
          description: e?.description ?? '',
          photoId: options.photos ? e?.photoId : undefined,
          ateOut: e?.ateOut || undefined,
        };
      },
    );
    const extraMeals: ReportMeal[] = [...dayEntries.values()]
      .filter((e) => e.extra)
      .map((e) => ({
        slotId: e.slotId,
        slotName: e.extra?.name ?? 'Extra',
        time: e.extra?.time ?? '',
        logged: true,
        description: e.description,
        photoId: options.photos ? e.photoId : undefined,
        ateOut: e.ateOut || undefined,
        extra: true,
      }));
    // Los extraordinarios se intercalan por hora, pero no cuentan para el progreso.
    const meals = [...slotMeals, ...extraMeals].sort((a, b) => a.time.localeCompare(b.time));
    return {
      date,
      meals,
      done: slotMeals.filter((m) => m.logged).length,
      total: slotMeals.length,
      ...(options.exercise && {
        activities: dayActivities(log),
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
      ateOut: days.reduce((n, d) => n + d.meals.filter((m) => m.ateOut).length, 0),
      completeDays: days.filter((d) => d.total > 0 && d.done === d.total).length,
      activeDays: days.filter((d) => d.activities?.length || d.exercise).length,
      avgStress: avg(days.flatMap((d) => (d.stress ? [d.stress] : []))),
      avgWorkload: avg(days.flatMap((d) => (d.workload ? [d.workload] : []))),
    },
  };
}

/** Resumen del día: "Gimnasio, Correr (45 min): pierna · Estrés 2/5 (bajo) · Trabajo 4/5 (intenso)". */
export function dayDetails(d: ReportDay): string[] {
  const parts: string[] = [];
  const acts = activityNames(d.activities ?? []);
  if (acts.length || d.exercise || d.exerciseMinutes) {
    let s = acts.join(', ') || 'Ejercicio';
    if (d.exerciseMinutes) s += ` (${formatMinutes(d.exerciseMinutes)})`;
    if (d.exercise) s += `: ${d.exercise}`;
    parts.push(s);
  }
  const level = (s: string) => s.toLocaleLowerCase('es');
  if (d.stress) parts.push(`Estrés ${d.stress}/5 (${level(scaleText(STRESS_SCALE, d.stress))})`);
  if (d.workload) {
    parts.push(`Trabajo ${d.workload}/5 (${level(scaleText(WORKLOAD_SCALE, d.workload))})`);
  }
  return parts;
}

// ─── Tabla (PDF y enlace compartido) ──────────────────────────────────────────

export interface TableSlot {
  id: string;
  name: string;
  time: LocalTime;
  /** Los registros fuera de horario con hora en [from, to) van en la celda de esta comida. */
  from: string;
  to: string;
}

/**
 * Columnas de la tabla: una por comida configurada que aparezca en el periodo,
 * por hora. Lo de fuera de horario va en la celda de la comida a la que sigue
 * por hora (lo anterior a la primera comida, en la primera).
 */
export function tableSlots(days: ReportDay[]): TableSlot[] {
  const slots = new Map<string, { name: string; time: LocalTime }>();
  for (const d of days) {
    for (const m of d.meals) {
      if (!m.extra && !slots.has(m.slotId)) slots.set(m.slotId, { name: m.slotName, time: m.time });
    }
  }
  const sorted = [...slots].sort(([, a], [, b]) => a.time.localeCompare(b.time));
  return sorted.map(([id, s], k) => ({
    id,
    ...s,
    from: k === 0 ? '' : s.time,
    to: sorted[k + 1]?.[1].time ?? '99:99',
  }));
}

/** Registros fuera de horario que van en la celda de `slot` ese día. */
export function extrasIn(day: ReportDay, slot: TableSlot): ReportMeal[] {
  return day.meals.filter((x) => x.extra && x.time >= slot.from && x.time < slot.to);
}

/** Texto de una toma en la tabla, indicando si se hizo fuera de casa. */
export function mealText(m: ReportMeal): string {
  const text = m.description || 'Solo foto';
  return m.ateOut ? `${text} (fuera de casa)` : text;
}

/** Detallado: un bloque por día con fotos. Tabla: una fila por día, varias semanas por página. */
export type ReportLayout = 'detailed' | 'table';

export function reportFileName(
  r: Pick<Report, 'from' | 'to'>,
  layout: ReportLayout = 'detailed',
): string {
  return `diario-comidas_${r.from}_${r.to}${layout === 'table' ? '_tabla' : ''}.pdf`;
}
