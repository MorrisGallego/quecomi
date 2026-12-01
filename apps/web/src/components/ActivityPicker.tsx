import {
  ACTIVITIES,
  ACTIVITY_DURATIONS,
  type Activity,
  activityNames,
  formatMinutes,
} from '@diet/shared';
import { useId } from 'react';

const chip =
  'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition active:scale-95 has-focus-visible:outline-2 has-focus-visible:outline-accent';
const chipOn = 'border-accent bg-accent-bg text-accent';
const chipOff = 'border-line text-ink';

/** "Gimnasio, Correr · 45 min", o `null` si no hay actividad. */
export function activitySummary(
  activities: Activity[],
  minutes: number | undefined,
): string | null {
  if (!activities.length) return null;
  return [activityNames(activities).join(', '), minutes ? formatMinutes(minutes) : '']
    .filter(Boolean)
    .join(' · ');
}

/**
 * Actividad física del día: tipos (varios), duración rápida y detalles opcionales.
 * La duración y los detalles solo aparecen cuando hay alguna actividad marcada.
 */
export function ActivityPicker({
  activities,
  minutes,
  details,
  onActivities,
  onMinutes,
  onDetails,
  onDetailsBlur,
}: {
  activities: Activity[];
  minutes: number | undefined;
  details: string;
  onActivities: (a: Activity[]) => void;
  onMinutes: (m: number | undefined) => void;
  onDetails: (d: string) => void;
  onDetailsBlur: () => void;
}) {
  const detailsId = useId();
  const any = activities.length > 0;

  const toggle = (id: Activity) =>
    onActivities(
      activities.includes(id) ? activities.filter((a) => a !== id) : [...activities, id],
    );

  return (
    <div>
      <fieldset>
        <legend className="sr-only">Tipo de actividad</legend>
        <div className="flex flex-wrap gap-1.5">
          {ACTIVITIES.map((a) => {
            const on = activities.includes(a.id);
            return (
              <label
                key={a.id}
                className={`relative cursor-pointer ${chip} ${on ? chipOn : chipOff}`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(a.id)}
                  className="sr-only"
                />
                <span aria-hidden className={on ? '' : 'grayscale'}>
                  {a.emoji}
                </span>
                {a.text}
              </label>
            );
          })}
        </div>
      </fieldset>

      {any && (
        <>
          <fieldset className="mt-3">
            <legend className="text-xs text-ink-muted">Duración (minutos)</legend>
            <div className="mt-1 grid grid-cols-5 gap-1.5">
              {ACTIVITY_DURATIONS.map((m, i) => {
                const on = minutes === m;
                const last = i === ACTIVITY_DURATIONS.length - 1;
                return (
                  <label
                    key={m}
                    className={`relative cursor-pointer justify-center tabular-nums ${chip} ${on ? chipOn : chipOff}`}
                  >
                    <input
                      type="radio"
                      name={`${detailsId}-min`}
                      checked={on}
                      aria-label={last ? `${formatMinutes(m)} o más` : formatMinutes(m)}
                      onChange={() => onMinutes(m)}
                      onClick={() => on && onMinutes(undefined)}
                      className="sr-only"
                    />
                    <span aria-hidden>{last ? `${m}+` : m}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <label htmlFor={detailsId} className="mt-3 block text-xs text-ink-muted">
            Detalles (opcional)
          </label>
          <input
            id={detailsId}
            value={details}
            onChange={(e) => onDetails(e.target.value)}
            onBlur={onDetailsBlur}
            placeholder="Pierna y glúteo, 5 km…"
            className="mt-1 h-10 w-full rounded-lg border border-line bg-page px-3 text-sm"
          />
        </>
      )}
    </div>
  );
}
