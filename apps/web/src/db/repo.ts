import {
  addDays,
  compareSlots,
  type DayLog,
  type DayProgress,
  DEFAULT_SETTINGS,
  dayProgress,
  EXTRA_PREFIX,
  hasActivity,
  isExtraSlotId,
  type LocalDate,
  type LocalTime,
  type MealEntry,
  type MealSlot,
  type Settings,
  SLOT_OPENS_BEFORE_MIN,
  slotsForDay,
  timeToMinutes,
  uuidv7,
} from '@diet/shared';
import type { DietDB, Photo } from './db';

export function emptyDayLog(date: LocalDate): DayLog {
  return { date, gym: false, exercise: '', notes: '', updatedAt: 0 };
}

// ─── Franjas ────────────────────────────────────────────────────────────────

export const MAX_SLOTS = 10;
export const MAX_SLOT_NAME = 40;

/** Franjas vigentes hoy o en adelante (las que se configuran en Ajustes), ordenadas por hora. */
export async function listCurrentSlots(db: DietDB, today: LocalDate): Promise<MealSlot[]> {
  const all = await db.slots.toArray();
  return all
    .filter((s) => !s.activeUntil || s.activeUntil > today)
    .filter((s) => !(s.activeFrom && s.activeUntil && s.activeFrom >= s.activeUntil))
    .sort(compareSlots);
}

/** Registros no borrados de un día, indexados por franja. */
export async function entriesForDate(db: DietDB, date: LocalDate): Promise<Map<string, MealEntry>> {
  const rows = await db.entries.where('date').equals(date).toArray();
  return new Map(rows.filter((e) => !e.deleted).map((e) => [e.slotId, e]));
}

/** Todo lo que necesita la pantalla de un día. */
export async function loadDay(db: DietDB, date: LocalDate) {
  const [allSlots, entries, dayLog] = await Promise.all([
    db.slots.toArray(),
    entriesForDate(db, date),
    getDayLog(db, date),
  ]);
  const slots = slotsForDay(allSlots, date, new Set(entries.keys()));
  // Registros extraordinarios, ordenados por hora (no cuentan para el progreso).
  const extras = [...entries.values()]
    .filter((e) => e.extra)
    .sort((a, b) => (a.extra?.time ?? '').localeCompare(b.extra?.time ?? ''));
  return { slots, entries, extras, dayLog };
}

export interface SlotInput {
  name: string;
  time: LocalTime;
  reminderEnabled: boolean;
}

function validateSlot(input: SlotInput, others: MealSlot[]): SlotInput {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Ponle un nombre a la comida.');
  if (name.length > MAX_SLOT_NAME) throw new Error(`Máximo ${MAX_SLOT_NAME} caracteres.`);
  try {
    timeToMinutes(input.time);
  } catch {
    throw new Error('La hora no es válida.');
  }
  const key = name.toLocaleLowerCase('es');
  if (others.some((s) => s.name.toLocaleLowerCase('es') === key)) {
    throw new Error('Ya hay una comida con ese nombre.');
  }
  return { ...input, name };
}

/** Crea una franja vigente desde hoy (no afecta al progreso de días anteriores). */
export async function createSlot(db: DietDB, input: SlotInput, today: LocalDate) {
  return db.transaction('rw', db.slots, async () => {
    const current = await listCurrentSlots(db, today);
    if (current.length >= MAX_SLOTS) throw new Error(`Máximo ${MAX_SLOTS} comidas al día.`);
    const valid = validateSlot(input, current);
    const now = Date.now();
    const slot: MealSlot = { id: uuidv7(now), ...valid, activeFrom: today, updatedAt: now };
    await db.slots.add(slot);
    return slot;
  });
}

export async function updateSlot(db: DietDB, id: string, input: SlotInput, today: LocalDate) {
  return db.transaction('rw', db.slots, async () => {
    const current = await listCurrentSlots(db, today);
    const valid = validateSlot(
      input,
      current.filter((s) => s.id !== id),
    );
    await db.slots.update(id, { ...valid, updatedAt: Date.now() });
  });
}

/** Cambia solo el aviso de una franja (sin revalidar el resto). */
export async function setSlotReminder(db: DietDB, id: string, reminderEnabled: boolean) {
  await db.slots.update(id, { reminderEnabled, updatedAt: Date.now() });
}

/**
 * Retira una franja a partir de hoy. Los registros existentes se conservan y
 * la franja sigue apareciendo en los días en que se registró.
 */
export async function retireSlot(db: DietDB, id: string, today: LocalDate) {
  await db.slots.update(id, { activeUntil: today, updatedAt: Date.now() });
}

// ─── Ajustes ────────────────────────────────────────────────────────────────

function deviceTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export async function getSettings(db: DietDB): Promise<Settings> {
  const row = await db.settings.get('app');
  if (row) {
    const { id: _, ...settings } = row;
    return settings;
  }
  return { ...DEFAULT_SETTINGS, timezone: deviceTimezone(), updatedAt: 0 };
}

export async function updateSettings(
  db: DietDB,
  patch: Partial<Omit<Settings, 'updatedAt' | 'timezone'>>,
): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const next: Settings = {
      ...(await getSettings(db)),
      ...patch,
      timezone: deviceTimezone(),
      updatedAt: Date.now(),
    };
    await db.settings.put({ id: 'app', ...next });
    return next;
  });
}

// ─── Resumen de un rango (calendario y constancia) ────────────────────────────────────────────────────────────────────────────────────────

export interface RangeSummary {
  /** Progreso por día (solo días con algún registro o datos del día). */
  /** `active`: hubo actividad física. */
  days: Map<LocalDate, DayProgress & { active: boolean }>;
  completeDays: number;
  /** Días con al menos una comida registrada. */
  loggedDays: number;
  /** Días con actividad física. */
  activeDays: number;
  avgStress?: number;
  avgWorkload?: number;
}

/** Resumen de un rango [from, to] (ambos inclusive) para el calendario. */
export async function summarizeRange(
  db: DietDB,
  from: LocalDate,
  to: LocalDate,
): Promise<RangeSummary> {
  const [slots, entries, logs] = await Promise.all([
    db.slots.toArray(),
    db.entries.where('date').between(from, to, true, true).toArray(),
    db.dayLogs.where('date').between(from, to, true, true).toArray(),
  ]);

  const logged = new Map<LocalDate, Set<string>>();
  for (const e of entries) {
    if (e.deleted) continue;
    const set = logged.get(e.date) ?? new Set<string>();
    set.add(e.slotId);
    logged.set(e.date, set);
  }
  const logByDate = new Map(logs.map((l) => [l.date, l]));

  const days: RangeSummary['days'] = new Map();
  for (const date of new Set([...logged.keys(), ...logByDate.keys()])) {
    const p = dayProgress(slots, date, logged.get(date) ?? new Set());
    const log = logByDate.get(date);
    days.set(date, { ...p, active: log ? hasActivity(log) : false });
  }

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
  const values = [...days.values()];
  return {
    days,
    completeDays: values.filter((d) => d.total > 0 && d.done >= d.total).length,
    loggedDays: values.filter((d) => d.done > 0).length,
    activeDays: values.filter((d) => d.active).length,
    avgStress: avg(logs.flatMap((l) => (l.stress ? [l.stress] : []))),
    avgWorkload: avg(logs.flatMap((l) => (l.workload ? [l.workload] : []))),
  };
}

export interface SaveMealInput {
  date: LocalDate;
  slotId: string;
  description: string;
  /** `undefined` = no tocar la foto; `null` = quitarla; Photo = reemplazarla. */
  photo?: Pick<Photo, 'blob' | 'thumb'> | null;
  /** Para registros extraordinarios (`slotId` con prefijo `extra:`). */
  extra?: { name: string; time: LocalTime };
  /** Comida hecha fuera de casa. */
  ateOut?: boolean;
}

/** Identificador para un registro extraordinario nuevo. */
export const newExtraSlotId = () => `${EXTRA_PREFIX}${uuidv7()}`;

/** Crea o actualiza el registro de una franja en un día. */
export async function saveMeal(db: DietDB, input: SaveMealInput): Promise<MealEntry> {
  const description = input.description.trim();
  if (!description && !input.photo) {
    throw new Error('Añade una descripción o una foto');
  }
  if (isExtraSlotId(input.slotId) && !input.extra) {
    throw new Error('Falta la hora del registro extraordinario');
  }
  return db.transaction('rw', db.entries, db.photos, async () => {
    const now = Date.now();
    const existing = await db.entries.where({ date: input.date, slotId: input.slotId }).first();

    let photoId = existing?.deleted ? undefined : existing?.photoId;
    if (input.photo !== undefined) {
      if (photoId) await softDeletePhoto(db, photoId, now);
      photoId = undefined;
      if (input.photo) {
        photoId = uuidv7(now);
        await db.photos.add({ id: photoId, ...input.photo, updatedAt: now, deleted: false });
      }
    }

    const entry: MealEntry = {
      id: existing?.id ?? uuidv7(now),
      date: input.date,
      slotId: input.slotId,
      description,
      photoId,
      ...(input.extra && {
        extra: { name: input.extra.name.trim() || 'Extra', time: input.extra.time },
      }),
      ...(input.ateOut && { ateOut: true }),
      createdAt: existing && !existing.deleted ? existing.createdAt : now,
      updatedAt: now,
      deleted: false,
    };
    await db.entries.put(entry);
    return entry;
  });
}

/** Borrado lógico (tombstone) para que se propague en la sincronización. */
export async function deleteMeal(db: DietDB, date: LocalDate, slotId: string): Promise<void> {
  await db.transaction('rw', db.entries, db.photos, async () => {
    const existing = await db.entries.where({ date, slotId }).first();
    if (!existing || existing.deleted) return;
    const now = Date.now();
    if (existing.photoId) await softDeletePhoto(db, existing.photoId, now);
    await db.entries.put({
      ...existing,
      description: '',
      photoId: undefined,
      ateOut: undefined,
      deleted: true,
      updatedAt: now,
    });
  });
}

async function softDeletePhoto(db: DietDB, id: string, now: number) {
  const empty = new Blob([]);
  await db.photos.update(id, { blob: empty, thumb: empty, deleted: true, updatedAt: now });
}

export async function getDayLog(db: DietDB, date: LocalDate): Promise<DayLog> {
  return (await db.dayLogs.get(date)) ?? emptyDayLog(date);
}

export async function updateDayLog(
  db: DietDB,
  date: LocalDate,
  patch: Partial<Omit<DayLog, 'date' | 'updatedAt'>>,
): Promise<DayLog> {
  return db.transaction('rw', db.dayLogs, async () => {
    const current = await getDayLog(db, date);
    const next: DayLog = { ...current, ...patch, date, updatedAt: Date.now() };
    await db.dayLogs.put(next);
    return next;
  });
}

export type SlotStatus = 'done' | 'late' | 'pending' | 'locked';

/**
 * Estado de una franja: registrada, atrasada (ya pasó su hora), pendiente o
 * bloqueada (hoy, y aún faltan más de 30 min: todavía no se puede registrar).
 */
export function slotStatus(
  slot: Pick<MealSlot, 'time'>,
  entry: MealEntry | undefined,
  date: LocalDate,
  now: Date,
  today: LocalDate,
): SlotStatus {
  if (entry) return 'done';
  if (date < today) return 'late';
  if (date > today) return 'pending';
  const minutes = now.getHours() * 60 + now.getMinutes();
  const at = timeToMinutes(slot.time);
  if (minutes < at - SLOT_OPENS_BEFORE_MIN) return 'locked';
  return minutes > at ? 'late' : 'pending';
}

// ─── Constancia ─────────────────────────────────────────────────────────────

export const STREAK_WINDOW = 30;

export interface StreakStats {
  /** Días con todas las comidas registradas en los últimos 30 días (hoy incluido). */
  completeDays: number;
  /** Días completos seguidos hasta hoy (si hoy aún no está completo, hasta ayer). */
  streak: number;
}

export async function streakStats(db: DietDB, today: LocalDate): Promise<StreakStats> {
  const from = addDays(today, -(STREAK_WINDOW - 1));
  const { days } = await summarizeRange(db, from, today);
  const complete = (d: LocalDate) => {
    const p = days.get(d);
    return !!p && p.total > 0 && p.done >= p.total;
  };
  let streak = 0;
  // Hoy todavía está en curso: no rompe la racha si aún no está completo.
  let d = complete(today) ? today : addDays(today, -1);
  while (d >= from && complete(d)) {
    streak++;
    d = addDays(d, -1);
  }
  const completeDays = [...days.keys()].filter(complete).length;
  return { completeDays, streak };
}

// ─── Historial ────────────────────────────────────────────────────────────────

export interface HistoryItem {
  entry: MealEntry;
  /** Nombre de la comida configurada o del registro extraordinario. */
  name: string;
  time: LocalTime;
}

export interface HistoryDay {
  date: LocalDate;
  items: HistoryItem[];
}

/**
 * Tomas registradas, de la más reciente a la más antigua, agrupadas por día
 * (dentro de cada día, por hora). `limit` acota el número de tomas; `query`
 * filtra por texto en la descripción o el nombre, sin distinguir tildes.
 * `hasMore` indica si quedan tomas más antiguas por cargar.
 */
export async function listHistory(
  db: DietDB,
  { limit, query = '' }: { limit: number; query?: string },
): Promise<{ days: HistoryDay[]; hasMore: boolean }> {
  const slots = new Map((await db.slots.toArray()).map((s) => [s.id, s]));
  const nameOf = (e: MealEntry) => e.extra?.name || slots.get(e.slotId)?.name || 'Comida';
  const q = normalize(query.trim());
  const rows = await db.entries
    .orderBy('date')
    .reverse()
    .filter((e) => !e.deleted && (!q || normalize(`${nameOf(e)} ${e.description}`).includes(q)))
    .limit(limit + 1)
    .toArray();

  const hasMore = rows.length > limit;
  const byDate = new Map<LocalDate, HistoryItem[]>();
  for (const entry of rows.slice(0, limit)) {
    const items = byDate.get(entry.date) ?? [];
    items.push({
      entry,
      name: nameOf(entry),
      time: entry.extra?.time ?? slots.get(entry.slotId)?.time ?? '',
    });
    byDate.set(entry.date, items);
  }
  const days = [...byDate].map(([date, items]) => ({
    date,
    items: items.sort((a, b) => a.time.localeCompare(b.time)),
  }));
  return { days, hasMore };
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
