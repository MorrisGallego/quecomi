import { addDays, type MealEntry, type MealSlot } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  ImageIcon,
  NotebookPen,
  Plus,
} from 'lucide-react';
import { Link, Navigate, Outlet, useParams } from 'react-router';
import { ProgressRing } from '../components/ProgressRing';
import { useDb } from '../db/DbContext';
import {
  entriesForDate,
  getDayLog,
  listActiveSlots,
  type SlotStatus,
  slotStatus,
} from '../db/repo';
import { dayTitle, isValidLocalDate, longDate } from '../lib/format';
import { useObjectUrl } from '../lib/useObjectUrl';
import { useNow } from '../lib/useToday';
import { DayLogSection } from './DayLogSection';

export function DayScreen() {
  const { date } = useParams();
  const db = useDb();
  const { now, today } = useNow();

  const valid = isValidLocalDate(date);
  const data = useLiveQuery(async () => {
    if (!valid) return undefined;
    const [slots, entries, dayLog] = await Promise.all([
      listActiveSlots(db),
      entriesForDate(db, date),
      getDayLog(db, date),
    ]);
    return { slots, entries, dayLog };
  }, [db, date, valid]);

  if (!valid) return <Navigate to={`/dia/${today}`} replace />;

  const done = data ? data.slots.filter((s) => data.entries.has(s.id)).length : 0;
  const total = data?.slots.length ?? 0;
  const title = dayTitle(date, today, addDays(today, -1), addDays(today, 1));

  return (
    <>
      <header className="mb-4 flex items-center justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <Link
              to={`/dia/${addDays(date, -1)}`}
              replace
              aria-label="Día anterior"
              className="-ml-2 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
            >
              <ChevronLeft size={20} />
            </Link>
            <h1 className="truncate text-xl font-medium">{title}</h1>
            <Link
              to={`/dia/${addDays(date, 1)}`}
              replace
              aria-label="Día siguiente"
              className="rounded-full p-2 text-ink-muted active:bg-neutral-bg"
            >
              <ChevronRight size={20} />
            </Link>
          </div>
          <p className="text-xs text-ink-muted">{longDate(date)}</p>
        </div>
        <ProgressRing done={done} total={total} />
      </header>

      {data && (
        <>
          <ul className="flex flex-col gap-2">
            {data.slots.map((slot) => (
              <li key={slot.id}>
                <MealCard
                  slot={slot}
                  entry={data.entries.get(slot.id)}
                  status={slotStatus(slot, data.entries.get(slot.id), date, now, today)}
                />
              </li>
            ))}
          </ul>

          <h2 className="mt-6 mb-2 font-medium">Tu día</h2>
          <DayLogSection key={date} initial={data.dayLog} />
        </>
      )}

      <Outlet />
    </>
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
  const db = useDb();
  const thumb = useLiveQuery(
    async () => (entry?.photoId ? (await db.photos.get(entry.photoId))?.thumb : undefined),
    [db, entry?.photoId],
  );
  const thumbUrl = useObjectUrl(thumb);

  const subtitle =
    entry?.description ||
    (entry?.photoId ? 'Foto sin descripción' : status === 'late' ? 'Pendiente' : 'Sin registrar');

  return (
    <Link
      to={`comida/${slot.id}`}
      className="flex items-center gap-3 rounded-xl border border-line bg-card p-2.5 active:bg-neutral-bg"
    >
      <div
        className={`flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg ${
          entry ? 'bg-warn-bg text-warn' : 'bg-neutral-bg text-ink-muted'
        }`}
      >
        {thumbUrl ? (
          <img src={thumbUrl} alt="" className="size-full object-cover" />
        ) : entry?.photoId ? (
          <ImageIcon size={20} aria-hidden />
        ) : entry ? (
          <NotebookPen size={20} aria-hidden />
        ) : (
          <Plus size={20} aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">{slot.name}</span>
          <span className="text-xs text-ink-muted">{slot.time}</span>
        </div>
        <p
          className={`truncate text-xs ${
            entry ? 'text-ink-muted' : status === 'late' ? 'text-warn' : 'text-ink-muted/70'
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
