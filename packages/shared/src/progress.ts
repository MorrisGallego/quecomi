import type { LocalDate, MealSlot } from './model';

/** ¿La franja estaba vigente ese día? */
export function slotAppliesOn(slot: Pick<MealSlot, 'activeFrom' | 'activeUntil'>, date: LocalDate) {
  if (slot.activeFrom && date < slot.activeFrom) return false;
  if (slot.activeUntil && date >= slot.activeUntil) return false;
  return true;
}

/** Compara franjas por hora y, a igual hora, por nombre. */
export function compareSlots(
  a: Pick<MealSlot, 'time' | 'name'>,
  b: Pick<MealSlot, 'time' | 'name'>,
) {
  return a.time.localeCompare(b.time) || a.name.localeCompare(b.name, 'es');
}

/**
 * Franjas que se muestran en un día: las vigentes ese día más las que tengan
 * un registro (aunque ya no estén vigentes), para no ocultar datos guardados.
 */
export function slotsForDay<S extends MealSlot>(
  slots: readonly S[],
  date: LocalDate,
  loggedSlotIds: ReadonlySet<string>,
): S[] {
  return slots.filter((s) => slotAppliesOn(s, date) || loggedSlotIds.has(s.id)).sort(compareSlots);
}

export interface DayProgress {
  done: number;
  total: number;
}

export function dayProgress(
  slots: readonly MealSlot[],
  date: LocalDate,
  loggedSlotIds: ReadonlySet<string>,
): DayProgress {
  const visible = slotsForDay(slots, date, loggedSlotIds);
  return { done: visible.filter((s) => loggedSlotIds.has(s.id)).length, total: visible.length };
}

export type CompletionLevel = 'none' | 'low' | 'partial' | 'complete';

/** Nivel de completitud para el calendario: completo, ≥60 %, algo, nada. */
export function completionLevel({ done, total }: DayProgress): CompletionLevel {
  if (done === 0 || total === 0) return 'none';
  if (done >= total) return 'complete';
  return done / total >= 0.6 ? 'partial' : 'low';
}
