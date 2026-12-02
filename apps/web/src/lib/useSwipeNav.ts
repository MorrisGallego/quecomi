import { useEffect, useRef } from 'react';

/** Distancia horizontal mínima (px) para cambiar de página. */
const THRESHOLD = 60;
/** Movimiento (px) a partir del cual se decide si el gesto es horizontal o vertical. */
const LOCK_AFTER = 10;
/** Margen (px) junto a los bordes reservado a los gestos del sistema (atrás en iOS/Android). */
const EDGE = 20;
/** Controles y zonas donde el deslizamiento tiene otro significado. */
const IGNORE = 'input, textarea, select, dialog, [role="dialog"], [data-no-swipe]';

interface Options {
  /** Deslizar hacia la derecha. */
  onPrev: () => void;
  /** Deslizar hacia la izquierda. */
  onNext: () => void;
  /** Si es falso, deslizar a la izquierda solo rebota (p. ej. no hay días futuros). */
  canNext: boolean;
}

/**
 * Cambia de página con un deslizamiento horizontal dentro del `<main>` que contiene a `el`.
 * Mientras se desliza, `el` acompaña al dedo con resistencia; el scroll
 * vertical no se toca (los listeners son pasivos).
 */
export function useSwipeNav(el: HTMLElement | null, options: Options) {
  const opts = useRef(options);
  opts.current = options;

  useEffect(() => {
    const area = el?.closest('main') ?? el;
    if (!el || !area) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let start: { x: number; y: number } | null = null;
    let axis: 'x' | 'y' | null = null;

    const setOffset = (dx: number, animate: boolean) => {
      if (reduceMotion) return;
      el.style.transition = animate ? 'transform 180ms ease-out' : 'none';
      el.style.transform = dx ? `translateX(${dx}px)` : '';
    };

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      const target = e.target as Element | null;
      start = null;
      axis = null;
      if (!t || e.touches.length > 1 || !target || target.closest(IGNORE)) return;
      if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
      start = { x: t.clientX, y: t.clientY };
    };

    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_AFTER) return;
        axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y';
      }
      if (axis !== 'x') return;
      // Más resistencia si no hay página siguiente.
      const blocked = dx < 0 && !opts.current.canNext;
      setOffset(dx * (blocked ? 0.12 : 0.35), false);
    };

    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      const wasX = axis === 'x';
      const from = start;
      start = null;
      axis = null;
      setOffset(0, true);
      if (!from || !t || !wasX) return;
      const dx = t.clientX - from.x;
      if (dx >= THRESHOLD) opts.current.onPrev();
      else if (dx <= -THRESHOLD && opts.current.canNext) opts.current.onNext();
    };

    const onCancel = () => {
      start = null;
      axis = null;
      setOffset(0, true);
    };

    area.addEventListener('touchstart', onStart, { passive: true });
    area.addEventListener('touchmove', onMove, { passive: true });
    area.addEventListener('touchend', onEnd, { passive: true });
    area.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      area.removeEventListener('touchstart', onStart);
      area.removeEventListener('touchmove', onMove);
      area.removeEventListener('touchend', onEnd);
      area.removeEventListener('touchcancel', onCancel);
      el.style.transform = '';
      el.style.transition = '';
    };
  }, [el]);
}
