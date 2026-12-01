import { type DayLog, STRESS_SCALE, WORKLOAD_SCALE } from '@diet/shared';
import { Dumbbell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ScalePicker } from '../components/ScalePicker';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import { updateDayLog } from '../db/repo';

type Patch = Partial<Omit<DayLog, 'date' | 'updatedAt'>>;

/**
 * Registro del día. Los campos de texto guardan con debounce; los selectores al instante.
 * Se monta con `key={date}` para reiniciar los borradores al cambiar de día.
 */
export function DayLogSection({ initial }: { initial: DayLog }) {
  const db = useDb();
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

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-card p-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          <Dumbbell size={18} aria-hidden />
          Fui al gimnasio
        </span>
        <Switch
          label="Fui al gimnasio"
          checked={log.gym}
          onChange={(gym) => change({ gym }, true)}
        />
      </div>

      <div className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">Ejercicio</span>
          <input
            value={log.exercise}
            onChange={(e) => change({ exercise: e.target.value }, false)}
            onBlur={flush}
            placeholder="Pierna + 20 min de cinta"
            className="h-10 w-full rounded-lg border border-line bg-page px-3 text-sm"
          />
        </label>
        <label className="w-20">
          <span className="sr-only">Minutos de ejercicio</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={600}
            value={log.exerciseMinutes ?? ''}
            onChange={(e) => {
              const n =
                e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value)));
              change({ exerciseMinutes: Number.isFinite(n) ? n : undefined }, false);
            }}
            onBlur={flush}
            placeholder="min"
            className="h-10 w-full rounded-lg border border-line bg-page px-3 text-sm"
          />
        </label>
      </div>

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
  );
}
