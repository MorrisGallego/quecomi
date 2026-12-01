import { Flame } from 'lucide-react';
import { STREAK_WINDOW, type StreakStats } from '../db/repo';

/**
 * Constancia: días completos de los últimos 30 ("12/30") y racha actual.
 * Pulsarlo abre el calendario. El nombre accesible empieza por el texto
 * visible y se completa con texto solo para lectores de pantalla.
 */
export function StreakBadge({
  stats,
  expanded,
  onClick,
}: {
  stats: StreakStats;
  expanded: boolean;
  onClick: () => void;
}) {
  const { completeDays, streak } = stats;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onClick}
      className="flex h-14 flex-col items-center justify-center rounded-xl px-2 active:bg-neutral-bg"
    >
      <span className="flex items-center gap-0.5 text-sm font-medium tabular-nums">
        <Flame
          size={16}
          aria-hidden
          className={streak > 0 ? 'fill-warn-bg text-warn' : 'text-ink-muted'}
        />
        {`${completeDays}/${STREAK_WINDOW}`}
        <span className="sr-only">{` días completos de los últimos ${STREAK_WINDOW},`}</span>
      </span>
      <span className="text-[11px] text-ink-muted">
        {streak > 0 ? `racha ${streak}` : 'días'}
        <span className="sr-only">
          {streak > 0 ? ` ${streak === 1 ? 'día seguido' : 'días seguidos'}` : ' sin racha'}
        </span>
      </span>
    </button>
  );
}
