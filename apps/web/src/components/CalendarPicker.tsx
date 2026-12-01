import { type CompletionLevel, completionLevel, type LocalDate } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useDb } from '../db/DbContext';
import { summarizeRange } from '../db/repo';
import { addMonths, monthGrid, monthRange, monthTitle, yearMonthOf } from '../lib/calendar';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** La menor de dos fechas o meses ISO (se comparan como texto). */
const minIso = (a: string, b: string) => (a.localeCompare(b) <= 0 ? a : b);

const DOT: Record<CompletionLevel, string> = {
  complete: 'bg-ok',
  partial: 'bg-warn',
  low: 'bg-danger',
  none: '',
};

/**
 * Calendario desplegable para saltar a un día. Cada día muestra un punto
 * según cuántas comidas se registraron.
 */
export function CalendarPicker({
  selected,
  today,
  onSelect,
}: {
  selected: LocalDate;
  today: LocalDate;
  onSelect: (date: LocalDate) => void;
}) {
  const db = useDb();
  const currentMonth = yearMonthOf(today);
  // Mes inicial: el del día que se está viendo (nunca uno futuro).
  const [month, setMonth] = useState(() => minIso(yearMonthOf(selected), currentMonth));

  const { from, to } = monthRange(month);
  // Los días futuros no se marcan.
  const end = minIso(to, today);
  const summary = useLiveQuery(() => summarizeRange(db, from, end), [db, from, end]);
  const grid = monthGrid(month);

  return (
    <section aria-label="Calendario" className="mb-4 rounded-xl border border-line bg-card p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          aria-label="Mes anterior"
          className="-ml-1 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
        >
          <ChevronLeft size={18} />
        </button>
        <h2 className="text-sm font-medium first-letter:uppercase" aria-live="polite">
          {monthTitle(month)}
        </h2>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          aria-label="Mes siguiente"
          disabled={month >= currentMonth}
          className="-mr-1 rounded-full p-2 text-ink-muted active:bg-neutral-bg disabled:invisible"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className="pb-1 text-xs text-ink-muted" aria-hidden>
            {d}
          </div>
        ))}
        {grid.dates.map((date, i) => {
          const day = summary?.days.get(date);
          const level = day ? completionLevel(day) : 'none';
          const isToday = date === today;
          const isSelected = date === selected;
          const n = Number(date.slice(8));
          const label = `${n}: ${day?.total ? `${day.done} de ${day.total} comidas` : 'sin registros'}${
            day?.active ? ', actividad física' : ''
          }`;
          return (
            <button
              key={date}
              type="button"
              aria-label={label}
              aria-current={isSelected ? 'date' : undefined}
              onClick={() => onSelect(date)}
              // Los días futuros no se pueden abrir: aún no hay nada que registrar.
              disabled={date > today}
              style={i === 0 ? { gridColumnStart: grid.offset + 1 } : undefined}
              className={`flex flex-col items-center rounded-lg py-1.5 enabled:active:bg-neutral-bg disabled:cursor-default ${
                isSelected ? 'bg-accent-bg text-accent' : date > today ? 'text-ink-muted' : ''
              } ${isToday ? 'font-semibold' : ''}`}
            >
              <span className="text-sm tabular-nums">{n}</span>
              <span className={`mt-1 size-1.5 rounded-full ${DOT[level]}`} />
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        <Legend className="bg-ok" text="Todas" />
        <Legend className="bg-warn" text="≥ 60 %" />
        <Legend className="bg-danger" text="Menos" />
        {selected !== today && (
          <button
            type="button"
            onClick={() => onSelect(today)}
            className="ml-auto font-medium text-accent"
          >
            Ir a hoy
          </button>
        )}
      </div>
    </section>
  );
}

function Legend({ className, text }: { className: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-2 rounded-full ${className}`} aria-hidden />
      {text}
    </span>
  );
}
