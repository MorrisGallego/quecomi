import { type CompletionLevel, completionLevel } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useDb } from '../db/DbContext';
import { summarizeRange } from '../db/repo';
import {
  addMonths,
  isValidYearMonth,
  monthGrid,
  monthRange,
  monthTitle,
  yearMonthOf,
} from '../lib/calendar';
import { useNow } from '../lib/useToday';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const DOT: Record<CompletionLevel, string> = {
  complete: 'bg-ok',
  partial: 'bg-warn',
  low: 'bg-danger',
  none: '',
};

const LEVEL_LABEL: Record<CompletionLevel, string> = {
  complete: 'completo',
  partial: 'casi completo',
  low: 'incompleto',
  none: 'sin registros',
};

const fmt1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function HistoryScreen() {
  const db = useDb();
  const { today } = useNow();
  const [params, setParams] = useSearchParams();
  const currentMonth = yearMonthOf(today);
  const param = params.get('mes');
  const month = isValidYearMonth(param) && param <= currentMonth ? param : currentMonth;

  const { from, to } = monthRange(month);
  // Los días futuros no cuentan ni se marcan (comparación de fechas ISO, no números).
  // biome-ignore lint/complexity/useMathMinMax: son cadenas YYYY-MM-DD
  const end = to < today ? to : today;
  const summary = useLiveQuery(() => summarizeRange(db, from, end), [db, from, end]);

  const goTo = (ym: string) => setParams(ym === currentMonth ? {} : { mes: ym }, { replace: true });

  // Días transcurridos del mes (para "días completos X de N").
  const elapsed =
    month < currentMonth
      ? Number(to.slice(8))
      : month === currentMonth
        ? Number(today.slice(8))
        : 0;
  const title = monthTitle(month);
  const grid = monthGrid(month);

  return (
    <>
      <h1 className="mb-3 text-xl font-medium">Historial</h1>

      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => goTo(addMonths(month, -1))}
          aria-label="Mes anterior"
          className="-ml-2 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
        >
          <ChevronLeft size={20} />
        </button>
        <h2 className="font-medium first-letter:uppercase" aria-live="polite">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => goTo(addMonths(month, 1))}
          aria-label="Mes siguiente"
          disabled={month >= currentMonth}
          className="-mr-2 rounded-full p-2 text-ink-muted active:bg-neutral-bg disabled:invisible"
        >
          <ChevronRight size={20} />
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
          const future = date > today;
          const isToday = date === today;
          const label = `${Number(date.slice(8))}: ${
            day?.total ? `${day.done} de ${day.total} comidas` : LEVEL_LABEL.none
          }${day?.gym ? ', gimnasio' : ''}`;
          return (
            <Link
              key={date}
              to={`/dia/${date}`}
              aria-label={label}
              style={i === 0 ? { gridColumnStart: grid.offset + 1 } : undefined}
              className={`flex flex-col items-center rounded-lg py-1.5 active:bg-neutral-bg ${
                isToday ? 'bg-accent-bg text-accent' : future ? 'text-ink-muted/60' : ''
              }`}
            >
              <span className="text-sm tabular-nums">{Number(date.slice(8))}</span>
              <span
                className={`mt-1 size-1.5 rounded-full ${DOT[level]} ${
                  level === 'none' && !future && day ? 'border border-line' : ''
                }`}
              />
            </Link>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        <Legend className="bg-ok" text="Todas" />
        <Legend className="bg-warn" text="≥ 60 %" />
        <Legend className="bg-danger" text="Menos" />
      </div>

      {summary && (
        <dl className="mt-5 grid grid-cols-2 gap-2">
          <Stat
            label="Días completos"
            value={elapsed ? `${summary.completeDays}/${elapsed}` : '—'}
          />
          <Stat label="Días con registros" value={elapsed ? String(summary.loggedDays) : '—'} />
          <Stat
            label="Gimnasio"
            value={`${summary.gymDays} ${summary.gymDays === 1 ? 'día' : 'días'}`}
          />
          <Stat
            label="Estrés / trabajo medio"
            value={
              summary.avgStress || summary.avgWorkload
                ? `${summary.avgStress ? fmt1.format(summary.avgStress) : '—'} / ${
                    summary.avgWorkload ? fmt1.format(summary.avgWorkload) : '—'
                  }`
                : '—'
            }
          />
        </dl>
      )}
    </>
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-neutral-bg p-3">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-lg font-medium tabular-nums">{value}</dd>
    </div>
  );
}
