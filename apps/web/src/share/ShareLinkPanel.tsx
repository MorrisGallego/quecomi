import { SHARE_LIMITS } from '@diet/shared';
import { Check, Copy, Link2, LoaderCircle, Share2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDb } from '../db/DbContext';
import { periodLabel } from '../lib/pdf';
import type { Report } from '../lib/report';
import { createShare, revokeShare, ShareApiError } from './api';
import { encodeShare, shareUrl } from './codec';
import { forgetShare, type SavedShare, saveShare, useSavedShares } from './store';

const EXPIRY: { days: (typeof SHARE_LIMITS.expiryDays)[number]; label: string }[] = [
  { days: 1, label: '1 día' },
  { days: 7, label: '1 semana' },
  { days: 30, label: '1 mes' },
];

const untilFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Crea un enlace de solo lectura con el informe elegido (y sus fotos), cifrado
 * en el dispositivo. También lista los enlaces vigentes para copiarlos o revocarlos.
 */
export function ShareLinkPanel({ report }: { report: Report | null | undefined }) {
  const db = useDb();
  const [days, setDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<SavedShare | null>(null);
  const shares = useSavedShares();

  // Cambiar la selección invalida el enlace recién creado (sigue en la lista).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reiniciar al cambiar la selección
  useEffect(() => {
    setCreated(null);
    setError('');
  }, [report, days]);

  const create = async () => {
    if (!report) return;
    setBusy(true);
    setError('');
    try {
      const photos = new Map<string, Blob>();
      for (const d of report.days) {
        for (const m of d.meals) {
          if (!m.photoId || photos.has(m.photoId)) continue;
          const p = await db.photos.get(m.photoId);
          if (p && !p.deleted) photos.set(m.photoId, p.blob);
        }
      }
      const { bytes, key } = await encodeShare(report, photos);
      if (bytes.length > SHARE_LIMITS.maxBytes) {
        setError('Ocupa demasiado. Prueba sin fotos o con menos días.');
        return;
      }
      const res = await createShare(bytes, days);
      const saved: SavedShare = {
        id: res.id,
        secret: res.secret,
        url: shareUrl(res.id, key),
        from: report.from,
        to: report.to,
        createdAt: Date.now(),
        expiresAt: res.expiresAt,
      };
      saveShare(saved);
      setCreated(saved);
    } catch (err) {
      console.error(err);
      setError(err instanceof ShareApiError ? err.message : 'No se pudo crear el enlace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 flex flex-col gap-3">
      <fieldset className="rounded-xl border border-line bg-card p-3">
        <legend className="sr-only">Disponible durante</legend>
        <p aria-hidden className="mb-2 text-sm text-ink-muted">
          Disponible durante
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {EXPIRY.map((e) => (
            <label
              key={e.days}
              className={`relative flex h-9 cursor-pointer items-center justify-center rounded-lg border text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent ${
                days === e.days ? 'border-accent bg-accent-bg text-accent' : 'border-line'
              }`}
            >
              <input
                type="radio"
                name="expiry"
                value={e.days}
                checked={days === e.days}
                onChange={() => setDays(e.days)}
                className="sr-only"
              />
              {e.label}
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          Quien tenga el enlace podrá ver este periodo sin instalar nada. Se cifra en tu móvil: el
          servidor no puede leerlo y lo borra al caducar.
        </p>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {created ? (
        <LinkResult share={created} fresh onRevoked={() => setCreated(null)} />
      ) : (
        <button
          type="button"
          onClick={create}
          disabled={!report || busy}
          className="flex h-12 items-center justify-center gap-2 rounded-lg bg-primary font-medium text-on-primary disabled:opacity-50"
        >
          {busy ? (
            <>
              <LoaderCircle size={18} className="animate-spin" aria-hidden /> Creando enlace…
            </>
          ) : (
            <>
              <Link2 size={18} aria-hidden /> Crear enlace
            </>
          )}
        </button>
      )}

      {shares.filter((s) => s.id !== created?.id).length > 0 && (
        <section aria-labelledby="shares-title" className="mt-2">
          <h3 id="shares-title" className="mb-2 text-sm text-ink-muted">
            Enlaces activos
          </h3>
          <ul className="flex flex-col gap-2">
            {shares
              .filter((s) => s.id !== created?.id)
              .map((s) => (
                <li key={s.id}>
                  <LinkResult share={s} />
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function LinkResult({
  share,
  fresh = false,
  onRevoked,
}: {
  share: SavedShare;
  fresh?: boolean;
  onRevoked?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState('');
  const period = periodLabel(share.from, share.to);
  const canShare = typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('No se pudo copiar. Selecciona el enlace y cópialo a mano.');
    }
  };

  const send = async () => {
    try {
      await navigator.share({ title: `Diario de comidas · ${period}`, url: share.url });
    } catch {
      // Cancelado por el usuario.
    }
  };

  const revoke = async () => {
    setRevoking(true);
    setError('');
    try {
      await revokeShare(share.id, share.secret);
      forgetShare(share.id);
      onRevoked?.();
    } catch (err) {
      setError(err instanceof ShareApiError ? err.message : 'No se pudo revocar el enlace.');
      setRevoking(false);
    }
  };

  return (
    <div
      className={`rounded-xl border p-3 ${fresh ? 'border-ok/40 bg-ok-bg/40' : 'border-line bg-card'}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium first-letter:uppercase">{period}</p>
        <p className="shrink-0 text-xs text-ink-muted">
          Hasta el {untilFmt.format(share.expiresAt)}
        </p>
      </div>
      <input
        readOnly
        value={share.url}
        aria-label={`Enlace de ${period}`}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-2 h-9 w-full truncate rounded-lg border border-line bg-page px-2 text-xs text-ink-muted"
      />
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
      <div className="mt-2 flex gap-2">
        {canShare && (
          <button
            type="button"
            onClick={send}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-on-primary"
          >
            <Share2 size={16} aria-hidden /> Enviar
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-lg text-sm font-medium ${
            canShare ? 'border border-line active:bg-neutral-bg' : 'bg-primary text-on-primary'
          }`}
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
        <button
          type="button"
          onClick={revoke}
          disabled={revoking}
          aria-label={`Revocar el enlace de ${period}`}
          title="Revocar"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-line text-danger active:bg-neutral-bg disabled:opacity-50"
        >
          {revoking ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden />
          ) : (
            <Trash2 size={16} aria-hidden />
          )}
        </button>
      </div>
    </div>
  );
}
