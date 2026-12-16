import { activityNames, formatMinutes } from '@diet/shared';
import { MapPin } from 'lucide-react';
import { parseLocalDate } from '../lib/format';
import { capitalize } from '../lib/pdf';
import {
  extrasIn,
  type Report,
  type ReportDay,
  type ReportMeal,
  type TableSlot,
  tableSlots,
} from '../lib/report';

const dayFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/**
 * Tabla como la del PDF: una fila por día y una columna por comida; lo de fuera
 * de horario, en la celda de la comida anterior. A diferencia del PDF, las fotos
 * se ven en miniatura y se amplían al pulsarlas.
 */
export function ReportTable({
  report,
  urls,
  onZoom,
}: {
  report: Report;
  urls: Map<string, string>;
  onZoom: (url: string, alt: string) => void;
}) {
  const slots = tableSlots(report.days);
  const { exercise, wellbeing, notes } = report.options;
  const colCount = 1 + slots.length + (exercise ? 1 : 0) + (wellbeing ? 2 : 0);

  return (
    // En pantallas estrechas la tabla se desplaza en horizontal, con el día fijo.
    <div className="overflow-x-auto rounded-xl border border-line bg-card">
      <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
        <thead className="bg-neutral-bg text-xs">
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-24 bg-neutral-bg px-2 py-2 font-medium">
              Día
            </th>
            {slots.map((s) => (
              <th key={s.id} scope="col" className="px-2 py-2 font-medium">
                <span className="mr-1 font-normal tabular-nums text-ink-muted">{s.time}</span>{' '}
                {s.name}
              </th>
            ))}
            {exercise && (
              <th scope="col" className="w-40 px-2 py-2 font-medium">
                Actividad
              </th>
            )}
            {wellbeing && (
              <>
                <th scope="col" className="w-14 px-2 py-2 font-medium">
                  Estrés
                </th>
                <th scope="col" className="w-16 px-2 py-2 font-medium">
                  Trabajo
                </th>
              </>
            )}
          </tr>
        </thead>
        {report.days.map((day, i) => {
          const weekday = parseLocalDate(day.date).getDay();
          const weekend = weekday === 0 || weekday === 6;
          const bg = weekend ? 'bg-page' : 'bg-card';
          // Línea más marcada al empezar la semana.
          const border =
            weekday === 1 && i > 0 ? 'border-t-2 border-ink-muted/40' : 'border-t border-line';
          const note = notes && day.notes;
          return (
            <tbody key={day.date} className={`${bg} ${border} align-top`}>
              <tr>
                <th
                  scope="row"
                  rowSpan={note ? 2 : 1}
                  className={`sticky left-0 z-10 px-2 py-2 text-xs font-medium ${bg}`}
                >
                  {capitalize(dayFmt.format(parseLocalDate(day.date)).replace(/\./g, ''))}
                  {day.total > 0 && (
                    <span
                      className={`block font-normal tabular-nums ${
                        day.done === day.total ? 'text-ok' : 'text-ink-muted'
                      }`}
                    >
                      {day.done}/{day.total}
                    </span>
                  )}
                </th>
                {slots.map((s) => (
                  <SlotCell key={s.id} day={day} slot={s} urls={urls} onZoom={onZoom} />
                ))}
                {exercise && (
                  <td className="border-l border-line px-2 py-2 text-xs">{activity(day)}</td>
                )}
                {wellbeing && (
                  <>
                    <Level value={day.stress} />
                    <Level value={day.workload} />
                  </>
                )}
              </tr>
              {note && (
                <tr>
                  <td
                    colSpan={colCount - 1}
                    className="border-t border-l border-line px-2 py-1.5 text-xs italic whitespace-pre-line"
                  >
                    <span className="not-italic text-ink-muted">Nota: </span>
                    {day.notes}
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function SlotCell({
  day,
  slot,
  urls,
  onZoom,
}: {
  day: ReportDay;
  slot: TableSlot;
  urls: Map<string, string>;
  onZoom: (url: string, alt: string) => void;
}) {
  const m = day.meals.find((x) => x.slotId === slot.id);
  const extras = extrasIn(day, slot);
  // Esa comida no existía ese día.
  if (!m && !extras.length) return <td className="border-l border-line bg-neutral-bg/60" />;
  return (
    <td className={`border-l border-line px-2 py-2 text-xs ${m ? '' : 'bg-neutral-bg/60'}`}>
      {m &&
        (m.logged ? (
          <MealText meal={m} urls={urls} onZoom={onZoom} />
        ) : (
          <span className="text-ink-muted" title="Sin registrar">
            –
          </span>
        ))}
      {extras.map((x) => (
        <div key={x.slotId} className="mt-1.5 text-ink-muted">
          <MealText meal={x} urls={urls} onZoom={onZoom} prefix={`+ ${x.time} ${x.slotName}: `} />
        </div>
      ))}
    </td>
  );
}

function MealText({
  meal,
  urls,
  onZoom,
  prefix = '',
}: {
  meal: ReportMeal;
  urls: Map<string, string>;
  onZoom: (url: string, alt: string) => void;
  prefix?: string;
}) {
  const url = meal.photoId ? urls.get(meal.photoId) : undefined;
  const alt = `Foto de ${meal.slotName.toLowerCase()}`;
  return (
    <div className="flex items-start gap-1.5">
      <p className="min-w-0 flex-1 whitespace-pre-line">
        {prefix && <span className="font-medium">{prefix}</span>}
        {meal.description || <span className="italic text-ink-muted">Solo foto</span>}
        {meal.ateOut && (
          <span className="ml-1 inline-flex items-center gap-0.5 text-ink-muted">
            <MapPin size={11} aria-hidden />
            <span className="sr-only">fuera de casa</span>
          </span>
        )}
      </p>
      {url && (
        <button
          type="button"
          onClick={() => onZoom(url, alt)}
          aria-label={`Ampliar ${alt.toLowerCase()}`}
          className="size-9 shrink-0 overflow-hidden rounded bg-neutral-bg"
        >
          <img src={url} alt="" loading="lazy" className="size-full object-cover" />
        </button>
      )}
    </div>
  );
}

function activity(day: ReportDay): string {
  const acts = activityNames(day.activities ?? []);
  if (!acts.length && !day.exercise && !day.exerciseMinutes) return '';
  let s = acts.join(', ') || 'Ejercicio';
  if (day.exerciseMinutes) s += ` (${formatMinutes(day.exerciseMinutes)})`;
  if (day.exercise) s += `: ${day.exercise}`;
  return s;
}

function Level({ value }: { value: number | undefined }) {
  return (
    <td
      className={`border-l border-line px-2 py-2 text-xs tabular-nums ${
        value && value >= 4 ? 'font-medium text-warn' : ''
      }`}
    >
      {value ? `${value}/5` : ''}
    </td>
  );
}
