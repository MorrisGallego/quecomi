import { useLiveQuery } from 'dexie-react-hooks';
import { BellRing, LoaderCircle, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useDb } from '../db/DbContext';
import {
  disablePush,
  enablePush,
  notificationPermission,
  type PushHttp,
  pushHttp,
  pushSupport,
  testPush,
} from '../push/client';

const defaultHttp = pushHttp();

/** Estado de los avisos en este dispositivo (permiso del navegador y registro en el servidor). */
export function PushDeviceRow({ http = defaultHttp }: { http?: PushHttp }) {
  const db = useDb();
  const row = useLiveQuery(async () => (await db.push.get('me')) ?? null, [db]);
  const [busy, setBusy] = useState<'on' | 'off' | 'test' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const support = pushSupport();
  const permission = notificationPermission();

  const run = async (kind: 'on' | 'off' | 'test', task: () => Promise<void>, okText?: string) => {
    setBusy(kind);
    setMsg(null);
    try {
      await task();
      if (okText) setMsg({ ok: true, text: okText });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Algo ha fallado.' });
    } finally {
      setBusy(null);
    }
  };

  let status: string;
  let action: React.ReactNode = null;
  if (support === 'ios-needs-install') {
    status = 'En iPhone, instala la app en la pantalla de inicio para recibir avisos.';
  } else if (support === 'unsupported') {
    status = 'Este navegador no permite avisos.';
  } else if (permission === 'denied') {
    status = 'Has bloqueado los avisos. Actívalos en los ajustes del navegador para esta app.';
  } else if (row) {
    status = 'Activados en este dispositivo';
    action = (
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() =>
            run(
              'test',
              () => testPush(db, http),
              'Aviso de prueba enviado. Llegará en unos segundos.',
            )
          }
          className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm disabled:opacity-50"
        >
          {busy === 'test' ? (
            <LoaderCircle size={14} className="animate-spin" aria-hidden />
          ) : (
            <BellRing size={14} aria-hidden />
          )}
          Probar
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run('off', () => disablePush(db, http))}
          className="h-9 rounded-lg border border-line px-3 text-sm disabled:opacity-50"
        >
          Desactivar
        </button>
      </div>
    );
  } else {
    status = 'Desactivados en este dispositivo';
    action = (
      <button
        type="button"
        disabled={busy !== null || row === undefined}
        onClick={() => run('on', () => enablePush(db, http), 'Avisos activados.')}
        className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary disabled:opacity-50"
      >
        {busy === 'on' && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
        Activar
      </button>
    );
  }

  return (
    <div className="p-3">
      <div className="flex items-center gap-3">
        <Smartphone size={18} className="shrink-0 text-ink-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <div>Avisos en este dispositivo</div>
          <div className={`text-xs ${row ? 'text-ok' : 'text-ink-muted'}`}>{status}</div>
        </div>
      </div>
      {action && <div className="mt-2 flex justify-end">{action}</div>}
      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`mt-2 text-xs ${msg.ok ? 'text-ok' : 'text-danger'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
