import { addDays, type MealEntry, type MealSlot, slotOpensAt } from '@diet/shared';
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
import { useState } from 'react';
import { Link, Navigate, Outlet, useNavigate, useParams } from 'react-router';
import { CalendarPicker } from '../components/CalendarPicker';
import { MealThumb } from '../components/MealThumb';
import { ProgressRing } from '../components/ProgressRing';
import { StreakBadge } from '../components/StreakBadge';
import { useDb } from '../db/DbContext';
import { loadDay, type SlotStatus, slotStatus, streakStats } from '../db/repo';
import { daySubtitle, dayTitle, isValidLocalDate } from '../lib/format';
import { useSwipeNav } from '../lib/useSwipeNav';
import { useNow } from '../lib/useToday';
import { DayLogSection } from './DayLogSection';

export function DayScreen() {
  const { date } = useParams();
  const db = useDb();
  const { now, today } = useNow();
  const navigate = useNavigate();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [content, setContent] = useState<HTMLDivElement | null>(null);

  const valid = isValidLocalDate(date);
  const data = useLiveQuery(async () => {
    if (!valid) return undefined;
    return loadDay(db, date);
  }, [db, date, valid]);
  // La constancia siempre se mide hasta hoy, se esté viendo el día que sea.
  const stats = useLiveQuery(() => streakStats(db, today), [db, today]);

  // Deslizar a la derecha: día anterior; a la izquierda: siguiente (nunca más allá de hoy).
  const goTo = (days: number) => {
    if (valid) navigate(`/dia/${addDays(date, days)}`, { replace: true });
  };
  useSwipeNav(content, {
    onPrev: () => goTo(-1),
    onNext: () => goTo(1),
    canNext: valid && date < today,
  });

  // Días no válidos o futuros: no se puede registrar nada todavía.
  if (!valid || date > today) return <Navigate to={`/dia/${today}`} replace />;

  const done = data ? data.slots.filter((s) => data.entries.has(s.id)).length : 0;
  const total = data?.slots.length ?? 0;
  const title = dayTitle(date, today, addDays(today, -1));
  const isToday = date === today;
  const toggleCalendar = () => setCalendarOpen((o) => !o);

  return (
    <>
      <div ref={setContent}>
        <header className="mb-4 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center">
              <Link
                to={`/dia/${addDays(date, -1)}`}
                replace
                aria-label="Día anterior"
                className="-ml-2 shrink-0 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
              >
                <ChevronLeft size={20} />
              </Link>
              <h1 className="min-w-0">
                <button
                  type="button"
                  onClick={toggleCalendar}
                  aria-expanded={calendarOpen}
                  aria-describedby="calendar-hint"
                  className="flex max-w-full items-center gap-1 rounded-lg px-1 text-xl font-medium active:bg-neutral-bg"
                >
                  <span className="min-w-0 truncate">{title}</span>
                </button>
              </h1>
              <span id="calendar-hint" className="sr-only">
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
              <StreakBadge stats={stats} expanded={calendarOpen} onClick={toggleCalendar} />
            )}
            <ProgressRing done={done} total={total} />
          </div>
        </header>

        {calendarOpen && (
          <CalendarPicker
            key={date}
            selected={date}
            today={today}
            onSelect={(d) => {
              setCalendarOpen(false);
              if (d !== date) navigate(`/dia/${d}`, { replace: true });
            }}
          />
        )}

        {data && (
          <>
            <ul className="flex flex-col gap-2">
              {mergeByTime(data.slots, data.extras).map((item) =>
                item.kind === 'slot' ? (
                  <li key={item.slot.id}>
                    <MealCard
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
                    <ExtraCard entry={item.entry} />
                  </li>
                ),
              )}
            </ul>
            <Link
              to="extra"
              className="mt-2 flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-ink-muted active:bg-neutral-bg"
            >
              <Plus size={16} aria-hidden /> Añadir algo fuera de horario
            </Link>

            {/* La clave sale de los datos, no de la URL: al cambiar de día, `data` sigue siendo
              el del día anterior hasta que llega la consulta nueva, y la sección copia
              `initial` a su estado solo al montarse. */}
            <DayLogSection key={data.dayLog.date} initial={data.dayLog} />
          </>
        )}
      </div>

      <Outlet />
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
function ExtraCard({ entry }: { entry: MealEntry }) {
  return (
    <Link
      to={`comida/${encodeURIComponent(entry.slotId)}`}
      className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg"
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
  slot,
  entry,
  status,
}: {
  slot: MealSlot;
  entry: MealEntry | undefined;
  status: SlotStatus;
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
      to={`comida/${slot.id}`}
      className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg"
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
