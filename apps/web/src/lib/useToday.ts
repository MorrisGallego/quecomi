import { type LocalDate, toLocalDate } from '@diet/shared';
import { useEffect, useState } from 'react';

/** Fecha y hora actuales, refrescadas cada minuto (para estados "atrasada" y el cambio de día). */
export function useNow(intervalMs = 60_000): { now: Date; today: LocalDate } {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    const onVisible = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
  return { now, today: toLocalDate(now) };
}
