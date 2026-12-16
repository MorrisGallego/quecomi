import { addDays, isExtraSlotId } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Dumbbell, MapPin, NotebookPen, Search, Share2, Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, Outlet } from 'react-router';
import { MealThumb } from '../components/MealThumb';
import { useDb } from '../db/DbContext';
import { type HistoryItem, listHistory, summarizeRange } from '../db/repo';
import { dayTitle, parseLocalDate } from '../lib/format';
import { useNow } from '../lib/useToday';

/** Tomas que se cargan cada vez que se llega al final. */
const PAGE = 40;

/**
 * Historial de tomas registradas, de la más reciente a la más antigua y
 * agrupadas por día. Desde aquí se comparte con la nutricionista (PDF o enlace).
 */
export function HistoryScreen() {
  const db = useDb();
  const { today } = useNow();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const endRef = useRef<HTMLDivElement>(null);

  const data = useLiveQuery(async () => {
    const history = await listHistory(db, { limit, query });
    const oldest = history.days.at(-1)?.date;
    const summary = oldest ? await summarizeRange(db, oldest, today) : undefined;
    return { ...history, summary };
  }, [db, limit, query, today]);

  // Al buscar se vuelve a la primera página.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reiniciar al cambiar la búsqueda
  useEffect(() => setLimit(PAGE), [query]);

  // Al llegar al final, carga tomas más antiguas.
  const hasMore = data?.hasMore ?? false;
  useEffect(() => {
    const end = endRef.current;
    if (!end || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setLimit((l) => l + PAGE), {
      rootMargin: '300px',
    });
    io.observe(end);
    return () => io.disconnect();
  }, [hasMore]);

  const yesterday = addDays(today, -1);
  const year = today.slice(0, 4);

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-medium">Historial</h1>
        <Link
          to="exportar"
          className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-sm font-medium active:bg-neutral-bg"
        >
          <Share2 size={16} aria-hidden /> Compartir
        </Link>
      </div>

      <div className="relative mb-4 md:max-w-md">
        <label htmlFor={searchId} className="sr-only">
          Buscar en el historial
        </label>
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
        />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar: lentejas, cena…"
          className="h-10 w-full rounded-lg border border-line bg-card pr-3 pl-9 text-sm"
        />
      </div>

      {data && data.days.length === 0 && (
        <p className="mt-10 text-center text-sm text-ink-muted">
          {query.trim() ? (
            `Nada coincide con «${query.trim()}».`
          ) : (
            <>
              Aún no has registrado ninguna comida.{' '}
              <Link to={`/dia/${today}`} className="font-medium text-accent">
                Ir a hoy
              </Link>
            </>
          )}
        </p>
      )}

      {data?.days.map(({ date, items }) => {
        const day = data.summary?.days.get(date);
        const title = dayTitle(date, today, yesterday);
        return (
          <section key={date} aria-labelledby={`h-${date}`} className="mb-4">
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <h2 id={`h-${date}`} className="text-sm font-medium">
                <Link to={`/dia/${date}`} className="active:text-accent">
                  {title}
                  {date.slice(0, 4) !== year && ` ${date.slice(0, 4)}`}
                </Link>
              </h2>
              {day && day.total > 0 && (
                <span className="flex items-center gap-1.5 text-xs text-ink-muted">
                  {day.active && <Dumbbell size={12} aria-label="actividad física" />}
                  <span className={`tabular-nums ${day.done >= day.total ? 'text-ok' : ''}`}>
                    <span aria-hidden>
                      {day.done}/{day.total}
                    </span>
                    <span className="sr-only">
                      {day.done} de {day.total} comidas
                    </span>
                  </span>
                </span>
              )}
            </div>
            <ul className="grid gap-2 md:grid-cols-2">
              {items.map((item) => (
                <li key={item.entry.id}>
                  <HistoryRow date={date} item={item} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {hasMore && (
        <div ref={endRef} className="flex justify-center py-2">
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE)}
            className="text-sm font-medium text-accent"
          >
            Ver más antiguas
          </button>
        </div>
      )}

      <Outlet />
    </>
  );
}

function HistoryRow({ date, item }: { date: string; item: HistoryItem }) {
  const { entry, name, time } = item;
  const extra = isExtraSlotId(entry.slotId);
  return (
    <Link
      to={`/dia/${date}/comida/${encodeURIComponent(entry.slotId)}`}
      aria-label={`${name}, ${time}, ${longLabel(date)}${entry.ateOut ? ', fuera de casa' : ''}: ${entry.description || 'foto sin descripción'}`}
      className="flex h-full items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg md:hover:bg-neutral-bg"
    >
      <MealThumb
        entry={entry}
        fallback={
          extra ? <Sparkles size={20} aria-hidden /> : <NotebookPen size={20} aria-hidden />
        }
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{name}</span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-ink-muted">
            {entry?.ateOut && <MapPin size={12} aria-label="Fuera de casa" />}
            {extra && <span className="mr-0.5">Extra ·</span>}
            {time}
          </span>
        </div>
        <p className="line-clamp-2 text-xs text-ink-muted">
          {entry.description || 'Foto sin descripción'}
        </p>
      </div>
    </Link>
  );
}

const labelFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' });
const longLabel = (date: string) => labelFmt.format(parseLocalDate(date));
