import { addDays } from '@diet/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Dumbbell, Eye, FileText, LoaderCircle, Share2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Sheet, useCloseTo } from '../components/Sheet';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import { canShareFile, downloadFile, shareFile } from '../lib/files';
import { parseLocalDate } from '../lib/format';
import { periodLabel, photoToPdfImage, renderReportPdf } from '../lib/pdf';
import {
  buildReport,
  DEFAULT_REPORT_OPTIONS,
  type ReportLayout,
  type ReportOptions,
  reportFileName,
} from '../lib/report';
import { useNow } from '../lib/useToday';
import { ShareLinkPanel } from '../share/ShareLinkPanel';

type Preset = 'week' | 'twoWeeks' | 'month' | 'custom';

const PRESETS: { id: Preset; label: string }[] = [
  { id: 'week', label: '7 días' },
  { id: 'twoWeeks', label: '14 días' },
  { id: 'month', label: '30 días' },
  { id: 'custom', label: 'Fechas' },
];

const PRESET_DAYS: Record<Exclude<Preset, 'custom'>, number> = { week: 7, twoWeeks: 14, month: 30 };
const MAX_DAYS = 92;

/** Un PDF (detallado o en tabla) o un enlace web de solo lectura que caduca. */
type Format = 'pdf' | 'link';

const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: 'pdf', label: 'PDF', hint: 'Un archivo para descargar o enviar' },
  { id: 'link', label: 'Enlace', hint: 'Se abre en el navegador y caduca' },
];

const LAYOUTS: { id: ReportLayout; label: string; hint: string }[] = [
  { id: 'detailed', label: 'Detallado', hint: 'Un bloque por día, con fotos.' },
  { id: 'table', label: 'Tabla', hint: 'Una fila por día, varias semanas por hoja. Sin fotos.' },
];

const OPTION_LABELS: { key: keyof ReportOptions; label: string }[] = [
  { key: 'photos', label: 'Fotos' },
  { key: 'exercise', label: 'Ejercicio y gimnasio' },
  { key: 'wellbeing', label: 'Estrés y trabajo' },
  { key: 'notes', label: 'Notas del día' },
];

const dayShort = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });

/** Hoja para compartir el diario con la nutricionista (PDF o enlace): `/history/share`. */
export function ExportSheet() {
  const close = useCloseTo('/history');
  return (
    <Sheet labelledBy="export-title" onClose={close}>
      <div className="mb-3 flex items-center justify-between">
        <h2 id="export-title" className="text-base font-medium">
          Compartir
        </h2>
        <button
          type="button"
          onClick={close}
          aria-label="Cerrar"
          className="-mr-2 rounded-full p-2 text-ink-muted active:bg-neutral-bg"
        >
          <X size={20} />
        </button>
      </div>
      <ExportForm />
    </Sheet>
  );
}

function ExportForm() {
  const db = useDb();
  const { today } = useNow();
  const fromId = useId();
  const toId = useId();

  const [preset, setPreset] = useState<Preset>('week');
  const [custom, setCustom] = useState({ from: addDays(today, -6), to: today });
  const [format, setFormat] = useState<Format>('pdf');
  const [layout, setLayout] = useState<ReportLayout>('detailed');
  const [options, setOptions] = useState(DEFAULT_REPORT_OPTIONS);
  const [pdf, setPdf] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { from, to, rangeError } = useMemo(() => {
    if (preset !== 'custom') {
      return { from: addDays(today, -(PRESET_DAYS[preset] - 1)), to: today, rangeError: '' };
    }
    const { from, to } = custom;
    if (!from || !to) return { from, to, rangeError: 'Elige las dos fechas.' };
    if (from > to) return { from, to, rangeError: 'La fecha de inicio va después de la de fin.' };
    if (to > today) return { from, to, rangeError: 'No se pueden incluir días futuros.' };
    const days = Math.round(
      (parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86_400_000,
    );
    if (days + 1 > MAX_DAYS) return { from, to, rangeError: `Máximo ${MAX_DAYS} días.` };
    return { from, to, rangeError: '' };
  }, [preset, custom, today]);

  const report = useLiveQuery(
    async () => (rangeError ? null : buildReport(db, from, to, options)),
    [db, from, to, options, rangeError],
  );

  // Cualquier cambio invalida el PDF ya generado.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reiniciar al cambiar la selección
  useEffect(() => {
    setPdf(null);
    setError('');
  }, [from, to, options, layout, format]);

  const generate = async () => {
    if (!report) return;
    setBusy(true);
    setError('');
    try {
      const blob =
        layout === 'table'
          ? await (await import('../lib/pdfTable')).renderTablePdf(report)
          : await renderReportPdf(report, async (id) => {
              const photo = await db.photos.get(id);
              return photo && !photo.deleted ? photoToPdfImage(photo.blob) : null;
            });
      setPdf(
        new File([blob], reportFileName(report, layout), {
          type: 'application/pdf',
        }),
      );
    } catch (err) {
      console.error(err);
      setError('No se pudo generar el PDF. Prueba sin fotos o con menos días.');
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!pdf) return;
    try {
      await shareFile(pdf, `Diario de comidas · ${periodLabel(from, to)}`);
    } catch {
      setError('No se pudo compartir. Descárgalo y envíalo desde tus archivos.');
    }
  };

  const t = report?.totals;

  return (
    <>
      <section aria-labelledby="period-title" className="rounded-xl border border-line bg-card p-3">
        <h3 id="layout-title" className="mb-2 text-sm text-ink-muted">
          Formato
        </h3>
        <fieldset aria-labelledby="layout-title" className="mb-3 grid grid-cols-2 gap-1.5">
          {FORMATS.map((f) => (
            <label
              key={f.id}
              className={`relative flex cursor-pointer flex-col rounded-lg border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                format === f.id ? 'border-accent bg-accent-bg text-accent' : 'border-line'
              }`}
            >
              <input
                type="radio"
                name="format"
                value={f.id}
                checked={format === f.id}
                onChange={() => setFormat(f.id)}
                className="sr-only"
              />
              <span className="text-sm font-medium">{f.label}</span>
              {/* Seleccionado, hereda el color de acento (el gris no contrasta sobre ese fondo). */}
              <span className={`text-xs ${format === f.id ? '' : 'text-ink-muted'}`}>{f.hint}</span>
            </label>
          ))}
        </fieldset>

        {format === 'pdf' && (
          <>
            <h3 id="pdf-layout-title" className="mb-2 text-sm text-ink-muted">
              Diseño del PDF
            </h3>
            <fieldset aria-labelledby="pdf-layout-title" className="grid grid-cols-2 gap-1.5">
              {LAYOUTS.map((l) => (
                <label
                  key={l.id}
                  className={`relative flex h-9 cursor-pointer items-center justify-center rounded-lg border text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                    layout === l.id ? 'border-accent bg-accent-bg text-accent' : 'border-line'
                  }`}
                >
                  <input
                    type="radio"
                    name="layout"
                    value={l.id}
                    checked={layout === l.id}
                    onChange={() => setLayout(l.id)}
                    className="sr-only"
                  />
                  {l.label}
                </label>
              ))}
            </fieldset>
            <p className="mt-1.5 mb-3 text-xs text-ink-muted">
              {LAYOUTS.find((l) => l.id === layout)?.hint}
            </p>
          </>
        )}

        <h3 id="period-title" className="mb-2 text-sm text-ink-muted">
          Periodo
        </h3>
        <fieldset aria-labelledby="period-title" className="grid grid-cols-4 gap-1.5">
          {PRESETS.map((p) => (
            <label
              key={p.id}
              className={`relative flex h-9 cursor-pointer items-center justify-center rounded-lg border text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                preset === p.id ? 'border-accent bg-accent-bg text-accent' : 'border-line'
              }`}
            >
              <input
                type="radio"
                name="period"
                value={p.id}
                checked={preset === p.id}
                onChange={() => setPreset(p.id)}
                className="sr-only"
              />
              {p.label}
            </label>
          ))}
        </fieldset>

        {preset === 'custom' && (
          <div className="mt-3 flex gap-2">
            <label htmlFor={fromId} className="flex-1 text-xs text-ink-muted">
              Desde
              <input
                id={fromId}
                type="date"
                value={custom.from}
                max={today}
                onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                className="mt-1 h-10 w-full rounded-lg border border-line bg-page px-2 text-sm text-ink"
              />
            </label>
            <label htmlFor={toId} className="flex-1 text-xs text-ink-muted">
              Hasta
              <input
                id={toId}
                type="date"
                value={custom.to}
                max={today}
                onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                className="mt-1 h-10 w-full rounded-lg border border-line bg-page px-2 text-sm text-ink"
              />
            </label>
          </div>
        )}

        <p className="mt-3 text-sm first-letter:uppercase" aria-live="polite">
          {rangeError ? (
            <span role="alert" className="text-danger">
              {rangeError}
            </span>
          ) : t ? (
            <>
              {periodLabel(from, to)} ·{' '}
              <span className="text-ink-muted">
                {t.meals} de {t.expected} comidas · {t.photos} {t.photos === 1 ? 'foto' : 'fotos'}
              </span>
            </>
          ) : (
            ' '
          )}
        </p>

        <div className="mt-2 divide-y divide-line border-t border-line">
          {/* La tabla no lleva fotos: esa opción solo aplica al formato detallado. */}
          {OPTION_LABELS.filter(
            ({ key }) => format !== 'pdf' || layout !== 'table' || key !== 'photos',
          ).map(({ key, label }) => {
            const text = `Incluir ${label.toLowerCase()}`;
            return (
              <div key={key} className="flex items-center justify-between py-2.5">
                <span className="text-sm">{text}</span>
                <Switch
                  label={text}
                  checked={options[key]}
                  onChange={(v) => setOptions((o) => ({ ...o, [key]: v }))}
                />
              </div>
            );
          })}
        </div>
      </section>

      {report && report.days.length > 0 && (
        <section aria-labelledby="preview-title" className="mt-4">
          <h3 id="preview-title" className="mb-2 text-sm text-ink-muted">
            Resumen por día
          </h3>
          <ul className="flex flex-wrap gap-1.5">
            {report.days.map((d) => (
              <li
                key={d.date}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
                  d.total && d.done === d.total
                    ? 'border-ok/40 bg-ok-bg text-ok'
                    : d.done
                      ? 'border-warn/40 bg-warn-bg text-warn'
                      : 'border-line text-ink-muted'
                }`}
              >
                <span>{dayShort.format(parseLocalDate(d.date))}</span>
                <span className="tabular-nums">
                  {d.done}/{d.total}
                </span>
                {(d.activities?.length || d.exercise) && (
                  <Dumbbell size={12} aria-label="actividad física" />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {format === 'link' ? (
        <ShareLinkPanel report={report} />
      ) : (
        <div className="mt-5 flex flex-col gap-2">
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {!pdf ? (
            <button
              type="button"
              onClick={generate}
              disabled={!report || busy}
              className="flex h-12 items-center justify-center gap-2 rounded-lg bg-primary font-medium text-on-primary disabled:opacity-50"
            >
              {busy ? (
                <>
                  <LoaderCircle size={18} className="animate-spin" aria-hidden /> Generando PDF…
                </>
              ) : (
                <>
                  <FileText size={18} aria-hidden /> Generar PDF
                </>
              )}
            </button>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm text-ok">
                <FileText size={16} aria-hidden /> {pdf.name} ·{' '}
                {Math.max(1, Math.round(pdf.size / 1024))} KB
              </p>
              <div className="flex gap-2">
                {canShareFile(pdf) && (
                  <button
                    type="button"
                    onClick={share}
                    className="flex h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-primary font-medium text-on-primary"
                  >
                    <Share2 size={18} aria-hidden /> Compartir
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadFile(pdf)}
                  className="flex h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-line font-medium active:bg-neutral-bg"
                >
                  <Download size={18} aria-hidden /> Descargar
                </button>
                <button
                  type="button"
                  aria-label="Ver PDF"
                  onClick={() => {
                    const url = URL.createObjectURL(pdf);
                    window.open(url, '_blank', 'noopener');
                    setTimeout(() => URL.revokeObjectURL(url), 60_000);
                  }}
                  className="flex h-12 w-12 items-center justify-center rounded-lg border border-line active:bg-neutral-bg"
                >
                  <Eye size={18} />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
