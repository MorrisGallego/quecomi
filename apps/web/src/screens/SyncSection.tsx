import { useLiveQuery } from 'dexie-react-hooks';
import {
  CircleAlert,
  CloudCheck,
  CloudOff,
  KeyRound,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useDb } from '../db/DbContext';
import { signOut } from '../sync/account';
import type { SyncStatus } from '../sync/manager';
import { useSync } from '../sync/SyncContext';

const rtf = new Intl.RelativeTimeFormat('es-ES', { numeric: 'auto' });

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.round((ts - now) / 1000);
  if (Math.abs(s) < 45) return 'ahora mismo';
  const m = Math.round(s / 60);
  if (Math.abs(m) < 60) return rtf.format(m, 'minute');
  const h = Math.round(m / 60);
  if (Math.abs(h) < 24) return rtf.format(h, 'hour');
  return rtf.format(Math.round(h / 24), 'day');
}

function statusLine(s: SyncStatus): { text: string; tone: 'ok' | 'muted' | 'warn' | 'danger' } {
  const last = 'lastSyncAt' in s && s.lastSyncAt ? `Última: ${relativeTime(s.lastSyncAt)}` : '';
  switch (s.phase) {
    case 'syncing':
      return { text: 'Sincronizando…', tone: 'muted' };
    case 'idle':
      return { text: last ? `Sincronizado · ${last.toLowerCase()}` : 'Sincronizado', tone: 'ok' };
    case 'offline':
      return { text: `Sin conexión${last ? ` · ${last.toLowerCase()}` : ''}`, tone: 'warn' };
    case 'error':
      return { text: `Error: ${s.message}`, tone: 'danger' };
    case 'needsLogin':
      return { text: 'La sesión ha caducado. Vuelve a entrar.', tone: 'warn' };
    default:
      return { text: 'Preparando…', tone: 'muted' };
  }
}

const TONE = { ok: 'text-ok', muted: 'text-ink-muted', warn: 'text-warn', danger: 'text-danger' };
const rowCls = 'flex w-full items-center gap-2 px-3 py-3 text-left active:bg-neutral-bg';

/** Cuenta y sincronización cifrada en Ajustes. */
export function SyncSection() {
  const db = useDb();
  const { manager, status } = useSync();
  const account = useLiveQuery(async () => (await db.account.get('me')) ?? null, [db]);
  const [confirmLogout, setConfirmLogout] = useState(false);

  if (!manager || account === undefined) return null;

  return (
    <section aria-labelledby="sync-title" className="mt-6">
      <h2 id="sync-title" className="mb-2 font-medium">
        Sincronización cifrada
      </h2>

      {!account ? (
        <div className="rounded-xl border border-line bg-card p-3 text-sm">
          <p className="flex gap-2">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-ok" aria-hidden />
            <span>
              Guarda una copia cifrada en el servidor y usa la app en varios dispositivos. Los datos
              se cifran en tu móvil con tu contraseña:{' '}
              <span className="text-ink-muted">ni el servidor puede leerlos.</span>
            </span>
          </p>
          <div className="mt-3 flex gap-2">
            <Link
              to="account/login"
              className="flex h-10 flex-1 items-center justify-center rounded-lg border border-line active:bg-neutral-bg"
            >
              Ya tengo cuenta
            </Link>
            <Link
              to="account/register"
              className="flex h-10 flex-1 items-center justify-center rounded-lg bg-primary font-medium text-on-primary"
            >
              Crear cuenta
            </Link>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-line rounded-xl border border-line bg-card text-sm">
          <div className="flex items-center gap-3 p-3">
            <UserRound size={18} className="shrink-0 text-ink-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{account.username}</div>
              <StatusText status={status} />
            </div>
            {status.phase === 'needsLogin' ? (
              <Link
                to="account/login"
                className="rounded-lg bg-primary px-3 py-1.5 font-medium text-on-primary"
              >
                Entrar
              </Link>
            ) : (
              <button
                type="button"
                aria-label="Sincronizar ahora"
                disabled={status.phase === 'syncing'}
                onClick={() => void manager.syncNow()}
                className="rounded-full p-2 text-ink-muted active:bg-neutral-bg disabled:opacity-50"
              >
                <RefreshCw size={18} className={status.phase === 'syncing' ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
          <Link to="account/change-password" className={rowCls}>
            <KeyRound size={16} className="text-ink-muted" aria-hidden /> Cambiar contraseña
          </Link>
          {confirmLogout ? (
            <div className="p-3">
              <p>Se cerrará la sesión en este dispositivo. Tus datos locales no se borran.</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="h-9 flex-1 rounded-lg border border-line"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut(db, manager.api);
                    setConfirmLogout(false);
                    void manager.syncNow();
                  }}
                  className="h-9 flex-1 rounded-lg bg-primary font-medium text-on-primary"
                >
                  Cerrar sesión
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmLogout(true)} className={rowCls}>
              <LogOut size={16} className="text-ink-muted" aria-hidden /> Cerrar sesión en este
              dispositivo
            </button>
          )}
          <Link to="account/delete" className={`${rowCls} text-danger`}>
            <Trash2 size={16} aria-hidden /> Borrar la cuenta del servidor
          </Link>
        </div>
      )}
    </section>
  );
}

function StatusText({ status }: { status: SyncStatus }) {
  const { text, tone } = statusLine(status);
  const Icon =
    status.phase === 'syncing'
      ? LoaderCircle
      : status.phase === 'idle'
        ? CloudCheck
        : status.phase === 'offline'
          ? CloudOff
          : CircleAlert;
  return (
    <div role="status" className={`flex items-center gap-1 text-xs ${TONE[tone]}`}>
      <Icon
        size={12}
        className={`shrink-0 ${status.phase === 'syncing' ? 'animate-spin' : ''}`}
        aria-hidden
      />
      <span className="truncate">{text}</span>
    </div>
  );
}
