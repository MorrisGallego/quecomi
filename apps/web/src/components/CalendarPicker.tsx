import { type CompletionLevel, completionLevel, type LocalDate } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDb } from '../db/DbContext';
import { summarizeRange } from '../db/repo';
import { addMonths, monthGrid, monthRange, monthTitle, yearMonthOf } from '../lib/calendar';
import { parseLocalDate } from '../lib/format';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
/** Meses que se añaden al llegar arriba del todo. */
const PAGE = 6;
/** Límite de meses cargados hacia atrás (10 años). */
const MAX_BACK = 120;

const DOT: Record<CompletionLevel, string> = {
  complete: 'bg-ok',
  partial: 'bg-warn',
  low: 'bg-danger',
  none: '',
};

const dayMonthFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' });

/** Meses entre dos YYYY-MM (b ≥ a). */
function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split('-').map(Number) as [number, number];
  const [yb, mb] = b.split('-').map(Number) as [number, number];
  return (yb - ya) * 12 + (mb - ma);
}

/**
 * Calendario desplegable con scroll infinito: los meses van seguidos, el más
 * reciente abajo, y al subir se cargan los anteriores. Cada día muestra un
 * punto según cuántas comidas se registraron.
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  /** Altura antes de añadir meses arriba, para mantener la posición visible. */
  const prevHeight = useRef<number | null>(null);

  // Empieza con el mes del día elegido y un par más por encima.
  const [back, setBack] = useState(() =>
    Math.min(MAX_BACK, monthsBetween(yearMonthOf(selected), currentMonth) + 2),
  );
  const months = Array.from({ length: back + 1 }, (_, i) => addMonths(currentMonth, i - back));

  const from = monthRange(months[0] as string).from;
  const summary = useLiveQuery(() => summarizeRange(db, from, today), [db, from, today]);

  // Al abrir, el día elegido queda a la vista (más o menos centrado).
  useLayoutEffect(() => {
    const box = scrollRef.current;
    const sel = box?.querySelector<HTMLElement>('[aria-current="date"]');
    if (box && sel) box.scrollTop = sel.offsetTop - box.clientHeight / 2;
  }, []);

  // Tras añadir meses arriba, se compensa el scroll para que no salte.
  // biome-ignore lint/correctness/useExhaustiveDependencies: se ejecuta al cambiar `back`
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box && prevHeight.current !== null) {
      box.scrollTop += box.scrollHeight - prevHeight.current;
      prevHeight.current = null;
    }
  }, [back]);

  // Al llegar arriba, carga meses anteriores.
  useEffect(() => {
    const box = scrollRef.current;
    const top = topRef.current;
    if (!box || !top || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        setBack((b) => {
          if (b >= MAX_BACK) return b;
          prevHeight.current = box.scrollHeight;
          return Math.min(MAX_BACK, b + PAGE);
        });
      },
      { root: box, rootMargin: '200px 0px 0px 0px' },
    );
    io.observe(top);
    return () => io.disconnect();
  }, []);

  return (
    <section aria-label="Calendario" className="mb-4 rounded-xl border border-line bg-card">
      <div
        ref={scrollRef}
        className="relative max-h-80 overflow-y-auto overscroll-contain rounded-t-xl px-3"
      >
        <div ref={topRef} aria-hidden className="h-px" />
        <div
          aria-hidden
          className="sticky top-0 z-20 grid grid-cols-7 gap-1 bg-card pt-2 pb-1 text-center text-xs text-ink-muted"
        >
          {WEEKDAYS.map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>

        {months.map((month) => {
          const grid = monthGrid(month);
          return (
            <fieldset
              key={month}
              aria-label={monthTitle(month)}
              className="m-0 min-w-0 border-0 p-0 pb-2"
            >
              <h3 className="sticky top-7 z-10 bg-card py-1.5 text-sm font-medium first-letter:uppercase">
                {monthTitle(month)}
              </h3>
              <div className="grid grid-cols-7 gap-1 text-center">
                {grid.dates.map((date, i) => {
                  const day = summary?.days.get(date);
                  const level = day ? completionLevel(day) : 'none';
                  const isSelected = date === selected;
                  const n = Number(date.slice(8));
                  const label = `${dayMonthFmt.format(parseLocalDate(date))}: ${
                    day?.total ? `${day.done} de ${day.total} comidas` : 'sin registros'
                  }${day?.active ? ', actividad física' : ''}`;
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
                        isSelected
                          ? 'bg-accent-bg text-accent'
                          : date > today
                            ? 'text-ink-muted'
                            : ''
                      } ${date === today ? 'font-semibold' : ''}`}
                    >
                      <span className="text-sm tabular-nums">{n}</span>
                      <span className={`mt-1 size-1.5 rounded-full ${DOT[level]}`} />
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-3 py-2 text-xs text-ink-muted">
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
