import { addDays, type LocalDate, type MealEntry, type MealSlot, slotOpensAt } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  Clock,
  MapPin,
  NotebookPen,
  Plus,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate, useParams } from 'react-router';
import { CalendarPicker } from '../components/CalendarPicker';
import { MealThumb } from '../components/MealThumb';
import { ProgressRing } from '../components/ProgressRing';
import { StreakBadge } from '../components/StreakBadge';
import { useDb } from '../db/DbContext';
import { loadDay, type SlotStatus, slotStatus, streakStats } from '../db/repo';
import { daySubtitle, dayTitle, isValidLocalDate } from '../lib/format';
import { useNow } from '../lib/useToday';
import { DayLogSection } from './DayLogSection';

type Stats = Awaited<ReturnType<typeof streakStats>>;

/**
 * Pantalla del día. Los días forman una tira horizontal con scroll nativo y `scroll-snap`:
 * el día anterior y el siguiente ya están pintados a los lados, así que deslizar es continuo.
 * Cuando el scroll se asienta en un día vecino, ese pasa a ser el día de la URL y la tira se
 * recoloca (sin que se note) para volver a tener un vecino a cada lado. No hay días futuros.
 */
export function DayScreen() {
  const { date } = useParams();
  const { now, today } = useNow();
  const db = useDb();
  const navigate = useNavigate();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const pager = useRef<HTMLDivElement>(null);

  const valid = isValidLocalDate(date) && date <= today;
  // La constancia siempre se mide hasta hoy, se esté viendo el día que sea.
  const stats = useLiveQuery(() => streakStats(db, today), [db, today]);

  // El día actual siempre está en la posición 1 (siempre hay día anterior).
  const days: LocalDate[] = valid
    ? [addDays(date, -1), date, ...(date < today ? [addDays(date, 1)] : [])]
    : [];
  const daysRef = useRef(days);
  daysRef.current = days;

  // Coloca la tira en el día actual: al entrar, al cambiar de día y al cambiar el ancho.
  // biome-ignore lint/correctness/useExhaustiveDependencies: se recoloca al cambiar `date`
  useLayoutEffect(() => {
    const el = pager.current;
    if (el) el.scrollLeft = el.clientWidth;
  }, [date, valid]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: la tira solo existe si `valid`
  useEffect(() => {
    const el = pager.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Solo cuenta un día cuando la tira está encajada en él (el dedo ya no la mueve).
    const settle = () => {
      clearTimeout(timer);
      const width = el.clientWidth;
      if (!width) return;
      const index = Math.round(el.scrollLeft / width);
      if (Math.abs(el.scrollLeft - index * width) > 2) return;
      const target = daysRef.current[index];
      if (index !== 1 && target) navigate(`/dia/${target}`, { replace: true });
    };
    // `scrollend` donde exista; si no, cuando deja de haber eventos de scroll.
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, 120);
    };
    const onResize = () => {
      el.scrollLeft = el.clientWidth;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', settle);
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', settle);
      window.removeEventListener('resize', onResize);
    };
  }, [navigate, valid]);

  // Días no válidos o futuros: no se puede registrar nada todavía.
  if (!valid) return <Navigate to={`/dia/${today}`} replace />;

  /** Flechas: desplazan la tira con animación; sin ella (o sin tira), navegan sin más. */
  const step = (delta: -1 | 1) => (e: MouseEvent) => {
    const el = pager.current;
    if (!el?.clientWidth || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault();
    el.scrollTo({ left: (1 + delta) * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <>
      <div
        ref={pager}
        data-day-pager
        className="-mx-4 flex snap-x snap-mandatory md:-mx-8 items-start overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {days.map((d) => {
          const current = d === date;
          return (
            // `relative`: lo posicionado dentro de un día (p. ej. `sr-only`) se queda en la tira;
            // si no, se coloca respecto a <main> y le añade un scroll horizontal.
            <div
              key={d}
              inert={!current}
              aria-hidden={!current || undefined}
              className="relative w-full shrink-0 snap-center snap-always px-4 md:px-8"
            >
              <DayPane
                date={d}
                today={today}
                now={now}
                stats={stats}
                calendarOpen={current && calendarOpen}
                onToggleCalendar={() => setCalendarOpen((o) => !o)}
                onSelectDay={(day) => {
                  setCalendarOpen(false);
                  if (day !== date) navigate(`/dia/${day}`, { replace: true });
                }}
                onStep={step}
              />
            </div>
          );
        })}
      </div>

      <Outlet />
    </>
  );
}

function DayPane({
  date,
  today,
  now,
  stats,
  calendarOpen,
  onToggleCalendar,
  onSelectDay,
  onStep,
}: {
  date: LocalDate;
  today: LocalDate;
  now: Date;
  stats: Stats | undefined;
  calendarOpen: boolean;
  onToggleCalendar: () => void;
  onSelectDay: (day: LocalDate) => void;
  onStep: (delta: -1 | 1) => (e: MouseEvent) => void;
}) {
  const db = useDb();
  const data = useLiveQuery(() => loadDay(db, date), [db, date]);

  const done = data ? data.slots.filter((s) => data.entries.has(s.id)).length : 0;
  const total = data?.slots.length ?? 0;
  const title = dayTitle(date, today, addDays(today, -1));
  const isToday = date === today;

  return (
    <>
      <header className="mb-4 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center">
            <Link
              to={`/dia/${addDays(date, -1)}`}
              replace
              onClick={onStep(-1)}
              aria-label="Día anterior"
              className="-ml-2 shrink-0 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
            >
              <ChevronLeft size={20} />
            </Link>
            <h1 className="min-w-0">
              <button
                type="button"
                onClick={onToggleCalendar}
                aria-expanded={calendarOpen}
                aria-describedby={`calendar-hint-${date}`}
                className="flex max-w-full items-center gap-1 rounded-lg px-1 text-xl font-medium active:bg-neutral-bg"
              >
                <span className="min-w-0 truncate">{title}</span>
              </button>
            </h1>
            <span id={`calendar-hint-${date}`} className="sr-only">
              {calendarOpen ? 'Cerrar el calendario' : 'Abrir el calendario'}
            </span>
            {isToday ? (
              // No hay días futuros: la flecha queda inactiva en hoy.
              <span aria-hidden className="shrink-0 p-2 text-line">
                <ChevronRight size={20} />
              </span>
            ) : (
              <Link
                to={`/dia/${addDays(date, 1)}`}
                replace
                onClick={onStep(1)}
                aria-label="Día siguiente"
                className="shrink-0 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
              >
                <ChevronRight size={20} />
              </Link>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <p className="min-w-0 truncate text-xs text-ink-muted">{daySubtitle(date, today)}</p>
            {!isToday && (
              <Link
                to={`/dia/${today}`}
                replace
                className="flex shrink-0 items-center gap-1 rounded-full bg-accent-bg px-2 py-0.5 text-xs font-medium text-accent"
              >
                <Undo2 size={12} aria-hidden /> Hoy
              </Link>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {stats && (
            <StreakBadge stats={stats} expanded={calendarOpen} onClick={onToggleCalendar} />
          )}
          <ProgressRing done={done} total={total} />
        </div>
      </header>

      {calendarOpen && (
        <CalendarPicker key={date} selected={date} today={today} onSelect={onSelectDay} />
      )}

      {data && (
        // En pantallas anchas, las comidas a la izquierda y el resto del día a la derecha.
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start lg:gap-8">
          <div>
            <ul className="flex flex-col gap-2">
              {mergeByTime(data.slots, data.extras).map((item) =>
                item.kind === 'slot' ? (
                  <li key={item.slot.id}>
                    <MealCard
                      date={date}
                      slot={item.slot}
                      entry={data.entries.get(item.slot.id)}
                      status={slotStatus(
                        item.slot,
                        data.entries.get(item.slot.id),
                        date,
                        now,
                        today,
                      )}
                    />
                  </li>
                ) : (
                  <li key={item.entry.id}>
                    <ExtraCard date={date} entry={item.entry} />
                  </li>
                ),
              )}
            </ul>
            <Link
              to={`/dia/${date}/extra`}
              className="mt-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-ink-muted active:bg-neutral-bg md:hover:bg-neutral-bg"
            >
              <Plus size={16} aria-hidden /> Añadir algo fuera de horario
            </Link>
          </div>

          <div className="lg:[&>section:first-child]:mt-0">
            <DayLogSection initial={data.dayLog} />
          </div>
        </div>
      )}
    </>
  );
}

type ListItem = { kind: 'slot'; slot: MealSlot } | { kind: 'extra'; entry: MealEntry };

/** Comidas configuradas y extraordinarias, ordenadas por hora. */
function mergeByTime(slots: MealSlot[], extras: MealEntry[]): ListItem[] {
  const items: (ListItem & { time: string })[] = [
    ...slots.map((slot) => ({ kind: 'slot' as const, slot, time: slot.time })),
    ...extras.map((entry) => ({ kind: 'extra' as const, entry, time: entry.extra?.time ?? '' })),
  ];
  return items.sort((a, b) => a.time.localeCompare(b.time));
}

/** Registro extraordinario: fuera de las comidas configuradas, no cuenta para el progreso. */
function ExtraCard({ date, entry }: { date: LocalDate; entry: MealEntry }) {
  return (
    <Link
      to={`/dia/${date}/comida/${encodeURIComponent(entry.slotId)}`}
      className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg md:hover:bg-neutral-bg"
    >
      <MealThumb entry={entry} fallback={<Sparkles size={20} aria-hidden />} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{entry.extra?.name}</span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-ink-muted">
            {entry?.ateOut && <MapPin size={12} aria-label="Fuera de casa" />}
            {entry.extra?.time}
          </span>
        </div>
        <p className="truncate text-xs text-ink-muted">
          {entry.description || 'Foto sin descripción'}
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-neutral-bg px-2 py-0.5 text-[11px] text-ink-muted">
        Extra
      </span>
    </Link>
  );
}

function MealCard({
  date,
  slot,
  entry,
  status,
}: {
  slot: MealSlot;
  entry: MealEntry | undefined;
  status: SlotStatus;
  date: LocalDate;
}) {
  // Todavía no se puede registrar: faltan más de 30 min para su hora.
  if (status === 'locked') {
    return (
      <div
        aria-disabled="true"
        className="flex items-center gap-3 rounded-xl border border-dashed border-line p-2.5"
      >
        <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-neutral-bg text-ink-muted">
          <Clock size={20} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-ink-muted">{slot.name}</span>
            <span className="text-xs text-ink-muted">{slot.time}</span>
          </div>
          <p className="truncate text-xs text-ink-muted">
            Podrás registrarla desde las {slotOpensAt(slot.time)}
          </p>
        </div>
      </div>
    );
  }

  const subtitle =
    entry?.description ||
    (entry?.photoId ? 'Foto sin descripción' : status === 'late' ? 'Pendiente' : 'Sin registrar');

  return (
    <Link
      to={`/dia/${date}/comida/${slot.id}`}
      className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg md:hover:bg-neutral-bg"
    >
      <MealThumb
        entry={entry}
        fallback={entry ? <NotebookPen size={20} aria-hidden /> : <Plus size={20} aria-hidden />}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">{slot.name}</span>
          <span className="flex items-center gap-1 text-xs text-ink-muted">
            {entry?.ateOut && <MapPin size={12} aria-label="Fuera de casa" />}
            {slot.time}
          </span>
        </div>
        <p
          className={`truncate text-xs ${
            entry ? 'text-ink-muted' : status === 'late' ? 'text-warn' : 'text-ink-muted'
          }`}
        >
          {subtitle}
        </p>
      </div>
      {entry ? (
        <CircleCheck size={22} className="shrink-0 text-ok" aria-label="Registrada" />
      ) : (
        <Circle
          size={22}
          className={`shrink-0 ${status === 'late' ? 'text-warn' : 'text-line'}`}
          aria-label={status === 'late' ? 'Pendiente, ya pasó la hora' : 'Sin registrar'}
        />
      )}
    </Link>
  );
}
