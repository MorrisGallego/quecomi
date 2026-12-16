import {
  activityNames,
  formatMinutes,
  type Scale1to5,
  STRESS_SCALE,
  scaleText,
  WORKLOAD_SCALE,
} from '@diet/shared';
import {
  CalendarDays,
  Dumbbell,
  ImageIcon,
  LoaderCircle,
  MapPin,
  NotebookPen,
  Table2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { longDate } from '../lib/format';
import { capitalize, periodLabel } from '../lib/pdf';
import type { ReportDay, ReportMeal } from '../lib/report';
import { fetchShare, ShareApiError } from './api';
import { decodeShare, type SharedCopy, ShareFormatError } from './codec';
import { ReportTable } from './ReportTable';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; copy: SharedCopy; expiresAt: number };

const dateTimeFmt = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});
const num1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

type Mode = 'days' | 'table';
const MODE_KEY = 'diet-tracker:shared-view';

/** La última vista elegida; si no hay, la tabla en pantallas anchas y los días en el móvil. */
function initialMode(): Mode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'days' || saved === 'table') return saved;
  } catch {}
  return window.matchMedia?.('(min-width: 1024px)').matches ? 'table' : 'days';
}

/** Id del enlace a partir de la ruta `/compartido/<id>`. */
const idFromPath = (path: string) => decodeURIComponent(path.split('/')[2] ?? '');

/**
 * Página de solo lectura que abre la nutricionista: `/compartido/<id>#<clave>`.
 * No usa la base de datos del navegador ni la sincronización: descarga la copia
 * cifrada, la descifra aquí con la clave del fragmento y la muestra.
 */
export function SharedView({ path, hash }: { path: string; hash: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    const id = idFromPath(path);
    const key = hash.replace(/^#/, '');
    if (!id || !key) {
      setState({
        status: 'error',
        message: 'Al enlace le falta una parte. Asegúrate de copiarlo entero.',
      });
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { bytes, expiresAt } = await fetchShare(id);
        const copy = await decodeShare(bytes, key);
        if (!cancelled) setState({ status: 'ready', copy, expiresAt });
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof ShareApiError && err.status === 404
            ? 'Este enlace ha caducado o ya no existe. Pide uno nuevo.'
            : err instanceof ShareApiError || err instanceof ShareFormatError
              ? err.message
              : 'No se pudo abrir el enlace.';
        setState({ status: 'error', message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path, hash]);

  if (state.status === 'loading') {
    return (
      <Centered>
        <LoaderCircle size={24} className="animate-spin text-ink-muted" aria-hidden />
        <p className="text-sm text-ink-muted" role="status">
          Abriendo el diario…
        </p>
      </Centered>
    );
  }
  if (state.status === 'error') {
    return (
      <Centered>
        <h1 className="text-lg font-medium">Diario de comidas</h1>
        <p role="alert" className="text-sm text-ink-muted">
          {state.message}
        </p>
      </Centered>
    );
  }
  return <Report copy={state.copy} expiresAt={state.expiresAt} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-3 p-6 text-center">
      {children}
    </main>
  );
}

function Report({ copy, expiresAt }: { copy: SharedCopy; expiresAt: number }) {
  const { report } = copy;
  const [zoomed, setZoomed] = useState<{ url: string; alt: string } | null>(null);
  const [mode, setModeState] = useState<Mode>(initialMode);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
  };
  const zoom = (url: string, alt: string) => setZoomed({ url, alt });

  // Una URL por foto mientras la página esté abierta (se crean y revocan en el
  // mismo efecto para que el doble montaje de StrictMode no deje URLs revocadas).
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    const map = new Map([...copy.photos].map(([id, blob]) => [id, URL.createObjectURL(blob)]));
    setUrls(map);
    return () => {
      for (const u of map.values()) URL.revokeObjectURL(u);
    };
  }, [copy]);

  const period = periodLabel(report.from, report.to);
  useEffect(() => {
    document.title = `Diario de comidas · ${period}`;
  }, [period]);

  const t = report.totals;
  const stats: { label: string; value: string }[] = [
    { label: 'Comidas registradas', value: `${t.meals} de ${t.expected}` },
    { label: 'Días completos', value: `${t.completeDays} de ${report.days.length}` },
    ...(report.options.exercise
      ? [{ label: 'Días con actividad', value: String(t.activeDays) }]
      : []),
    { label: 'Fuera de casa', value: String(t.ateOut) },
    ...(t.avgStress !== undefined
      ? [{ label: 'Estrés medio', value: `${num1.format(t.avgStress)}/5` }]
      : []),
    ...(t.avgWorkload !== undefined
      ? [{ label: 'Trabajo medio', value: `${num1.format(t.avgWorkload)}/5` }]
      : []),
  ];

  return (
    <div className="h-full overflow-y-auto">
      <main
        className={`mx-auto px-4 py-6 md:px-8 md:py-10 ${mode === 'table' ? 'max-w-7xl' : 'max-w-4xl'}`}
      >
        <header className="mb-6">
          <p className="text-sm text-ink-muted">Diario de comidas</p>
          <h1 className="text-2xl font-medium first-letter:uppercase">{period}</h1>
          <p className="mt-1 text-xs text-ink-muted">
            Compartido el {dateTimeFmt.format(copy.createdAt)}
            {expiresAt > 0 && ` · disponible hasta el ${dateTimeFmt.format(expiresAt)}`}
          </p>
        </header>

        <dl className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-line bg-card p-3">
              <dt className="text-xs text-ink-muted">{s.label}</dt>
              <dd className="mt-0.5 text-lg font-medium tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>

        <fieldset className="mb-4 flex justify-end">
          <legend className="sr-only">Vista</legend>
          <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
            {(
              [
                { id: 'days', label: 'Por días', Icon: CalendarDays },
                { id: 'table', label: 'Tabla', Icon: Table2 },
              ] as const
            ).map(({ id, label, Icon }) => (
              <label
                key={id}
                className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                  mode === id ? 'bg-accent-bg font-medium text-accent' : 'text-ink-muted'
                }`}
              >
                <input
                  type="radio"
                  name="view"
                  value={id}
                  checked={mode === id}
                  onChange={() => setMode(id)}
                  className="sr-only"
                />
                <Icon size={16} aria-hidden /> {label}
              </label>
            ))}
          </div>
        </fieldset>

        {mode === 'table' ? (
          <ReportTable report={report} urls={urls} onZoom={zoom} />
        ) : (
          <div className="flex flex-col gap-4">
            {report.days.map((d) => (
              <Day key={d.date} day={d} urls={urls} onZoom={zoom} />
            ))}
          </div>
        )}

        <p className="mt-8 text-center text-xs text-ink-muted">
          Copia de solo lectura, cifrada de extremo a extremo.
        </p>
      </main>

      {zoomed && <Lightbox {...zoomed} onClose={() => setZoomed(null)} />}
    </div>
  );
}

function Day({
  day,
  urls,
  onZoom,
}: {
  day: ReportDay;
  urls: Map<string, string>;
  onZoom: (url: string, alt: string) => void;
}) {
  const id = `day-${day.date}`;
  const complete = day.total > 0 && day.done === day.total;
  const acts = activityNames(day.activities ?? []);
  const hasExercise = acts.length > 0 || !!day.exercise || !!day.exerciseMinutes;
  const logged = day.meals.filter((m) => m.logged);
  // Las comidas sin registrar se resumen en una línea para no alargar la página.
  const missing = day.meals.filter((m) => !m.logged);

  return (
    <section aria-labelledby={id} className="rounded-xl border border-line bg-card">
      <div className="flex items-baseline justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 id={id} className="font-medium">
          {capitalize(longDate(day.date))}
        </h2>
        {day.total > 0 && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs tabular-nums ${
              complete ? 'bg-ok-bg text-ok' : day.done ? 'bg-warn-bg text-warn' : 'text-ink-muted'
            }`}
          >
            {day.done}/{day.total} comidas
          </span>
        )}
      </div>

      {logged.length > 0 && (
        <ul className="divide-y divide-line">
          {logged.map((m) => (
            <Meal key={m.slotId} meal={m} url={m.photoId && urls.get(m.photoId)} onZoom={onZoom} />
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <p
          className={`px-4 py-2.5 text-sm text-ink-muted ${logged.length ? 'border-t border-line' : ''}`}
        >
          {logged.length ? 'Sin registrar: ' : 'Nada registrado: '}
          {missing.map((m) => `${m.slotName} (${m.time})`).join(', ')}
        </p>
      )}

      {(hasExercise || day.stress || day.workload || day.notes) && (
        <div className="flex flex-col gap-1.5 border-t border-line bg-page/60 px-4 py-3 text-sm">
          {hasExercise && (
            <p className="flex gap-2">
              <Dumbbell size={16} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden />
              <span>
                <span className="sr-only">Actividad física: </span>
                {acts.join(', ') || 'Ejercicio'}
                {day.exerciseMinutes ? ` (${formatMinutes(day.exerciseMinutes)})` : ''}
                {day.exercise && <span className="text-ink-muted"> · {day.exercise}</span>}
              </span>
            </p>
          )}
          {(day.stress || day.workload) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {day.stress && <Level label="Estrés" value={day.stress} scale={STRESS_SCALE} />}
              {day.workload && (
                <Level label="Trabajo" value={day.workload} scale={WORKLOAD_SCALE} />
              )}
            </p>
          )}
          {day.notes && (
            <p className="flex gap-2">
              <NotebookPen size={16} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden />
              <span className="whitespace-pre-line">
                <span className="sr-only">Notas: </span>
                {day.notes}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Level({
  label,
  value,
  scale,
}: {
  label: string;
  value: Scale1to5;
  scale: typeof STRESS_SCALE;
}) {
  const opt = scale.find((o) => o.value === value);
  return (
    <span>
      <span className="text-ink-muted">{label}:</span> <span aria-hidden>{opt?.emoji} </span>
      {scaleText(scale, value)} ({value}/5)
    </span>
  );
}

function Meal({
  meal,
  url,
  onZoom,
}: {
  meal: ReportMeal;
  url: string | undefined | '';
  onZoom: (url: string, alt: string) => void;
}) {
  const alt = `Foto de ${meal.slotName.toLowerCase()}`;
  return (
    <li className="flex gap-3 px-4 py-3">
      <span className="w-11 shrink-0 pt-0.5 text-sm tabular-nums text-ink-muted">{meal.time}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium">{meal.slotName}</span>
          {meal.extra && (
            <span className="rounded-full bg-neutral-bg px-2 py-0.5 text-[11px] text-ink-muted">
              Extra
            </span>
          )}
          {meal.ateOut && (
            <span className="flex items-center gap-1 text-xs text-ink-muted">
              <MapPin size={12} aria-hidden /> Fuera de casa
            </span>
          )}
        </div>
        {(meal.description || !meal.photoId) && (
          <p className="mt-0.5 text-sm whitespace-pre-line">
            {meal.description || <span className="text-ink-muted italic">Sin descripción</span>}
          </p>
        )}
      </div>
      {url ? (
        <button
          type="button"
          onClick={() => onZoom(url, alt)}
          aria-label={`Ampliar ${alt.toLowerCase()}`}
          className="size-20 shrink-0 overflow-hidden rounded-lg bg-neutral-bg md:size-28"
        >
          <img src={url} alt="" loading="lazy" className="size-full object-cover" />
        </button>
      ) : meal.photoId ? (
        <span className="flex size-20 shrink-0 items-center justify-center rounded-lg bg-neutral-bg text-ink-muted md:size-28">
          <ImageIcon size={20} aria-label="Foto no incluida" />
        </span>
      ) : null}
    </li>
  );
}

function Lightbox({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-20 flex items-center justify-center bg-black/80 p-4"
    >
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0" />
      <img
        src={url}
        alt={alt}
        className="relative max-h-full max-w-full rounded-lg object-contain"
      />
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar"
        className="absolute top-3 right-3 rounded-full bg-black/50 p-2 text-white"
      >
        <X size={20} />
      </button>
    </div>
  );
}
