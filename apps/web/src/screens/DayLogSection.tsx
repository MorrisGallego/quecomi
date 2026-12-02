import { type DayLog, dayActivities, STRESS_SCALE, WORKLOAD_SCALE } from '@diet/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { ActivityPicker, activitySummary } from '../components/ActivityPicker';
import { ScalePicker } from '../components/ScalePicker';
import { useDb } from '../db/DbContext';
import { updateDayLog } from '../db/repo';

type Patch = Partial<Omit<DayLog, 'date' | 'updatedAt'>>;

/**
 * Registro del día. Los campos de texto guardan con debounce; los selectores al instante.
 * Se monta con `key={date}` para reiniciar los borradores al cambiar de día.
 */
export function DayLogSection({ initial }: { initial: DayLog }) {
  const db = useDb();
  const id = useId();
  const [log, setLog] = useState(initial);
  const pending = useRef<Patch>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length) void updateDayLog(db, initial.date, patch);
  };

  // Guarda lo pendiente al desmontar (cambio de día o de pantalla).
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al desmontar
  useEffect(() => flush, []);

  const change = (patch: Patch, immediate: boolean) => {
    setLog((l) => ({ ...l, ...patch }));
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current);
    if (immediate) flush();
    else timer.current = setTimeout(flush, 500);
  };

  const activities = dayActivities(log);
  const summary = activitySummary(activities, log.exerciseMinutes);

  return (
    <>
      <section aria-labelledby={`${id}-activity`} className="mt-6">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 id={`${id}-activity`} className="shrink-0 font-medium">
            Actividad física
          </h2>
          <span
            className={`truncate text-xs ${summary ? 'font-medium text-accent' : 'text-ink-muted'}`}
          >
            {summary ?? 'Ninguna'}
          </span>
        </div>
        <div className="rounded-xl border border-line bg-card p-3">
          <ActivityPicker
            activities={activities}
            minutes={log.exerciseMinutes}
            details={log.exercise}
            onActivities={(a) => change({ activities: a, gym: a.includes('gym') }, true)}
            onMinutes={(exerciseMinutes) => change({ exerciseMinutes }, true)}
            onDetails={(exercise) => change({ exercise }, false)}
            onDetailsBlur={flush}
          />
        </div>
      </section>

      <section aria-labelledby={`${id}-wellbeing`} className="mt-6">
        <h2 id={`${id}-wellbeing`} className="mb-2 font-medium">
          Cómo ha ido el día
        </h2>
        <div className="flex flex-col gap-4 rounded-xl border border-line bg-card p-3">
          <ScalePicker
            label="Estrés"
            scale={STRESS_SCALE}
            value={log.stress}
            onChange={(stress) => change({ stress }, true)}
          />
          <ScalePicker
            label="Trabajo"
            scale={WORKLOAD_SCALE}
            value={log.workload}
            onChange={(workload) => change({ workload }, true)}
          />
          <label>
            <span className="sr-only">Notas del día</span>
            <textarea
              value={log.notes}
              onChange={(e) => change({ notes: e.target.value }, false)}
              onBlur={flush}
              rows={2}
              placeholder="Notas (cómo te has sentido, hambre, sueño…)"
              className="w-full resize-none rounded-lg border border-line bg-page px-3 py-2 text-sm"
            />
          </label>
        </div>
      </section>
    </>
  );
}
