import { InvalidRecoveryKeyError, WrongPasswordError } from '@diet/crypto';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Copy, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Sheet, useCloseTo } from '../components/Sheet';
import { useDb } from '../db/DbContext';
import {
  changeAccountPassword,
  deleteRemoteAccount,
  MIN_ACCOUNT_PASSWORD,
  recoverAccount,
  signIn,
  signUp,
  validateNewPassword,
  validateUsername,
} from '../sync/account';
import { ApiError, NetworkError } from '../sync/api';
import { useSync } from '../sync/SyncContext';

type Mode = 'register' | 'login' | 'recover' | 'change-password' | 'delete';
const TITLES: Record<Mode, string> = {
  register: 'Crear cuenta',
  login: 'Entrar',
  recover: 'Recuperar acceso',
  'change-password': 'Cambiar contraseña',
  delete: 'Borrar cuenta del servidor',
};

const inputCls = 'h-11 w-full rounded-lg border border-line bg-page px-3 text-base';
const dangerCls =
  'flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-danger font-medium text-white disabled:opacity-60';
const primaryCls =
  'flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary font-medium text-on-primary disabled:opacity-60';

function errorText(err: unknown): string {
  if (err instanceof WrongPasswordError) return 'La contraseña no es correcta.';
  if (err instanceof InvalidRecoveryKeyError) return err.message;
  if (err instanceof NetworkError) return 'No hay conexión con el servidor. Inténtalo más tarde.';
  if (err instanceof ApiError || err instanceof Error) return err.message;
  return 'Algo ha fallado.';
}

/** Hoja de cuenta: `/settings/account/:mode`. */
export function AccountSheet() {
  const { mode = 'login' } = useParams();
  const close = useCloseTo('/settings');
  const m = (mode in TITLES ? mode : 'login') as Mode;
  return (
    <Sheet labelledBy="account-title" onClose={close}>
      <div className="mb-4 flex items-center justify-between">
        <h2 id="account-title" className="text-base font-medium">
          {TITLES[m]}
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
      <AccountForm key={m} mode={m} onDone={close} />
    </Sheet>
  );
}

function Field({
  label,
  hint,
  ...props
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">
        {label}
      </label>
      <input id={id} className={inputCls} {...props} />
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

function AccountForm({ mode, onDone }: { mode: Mode; onDone: () => void }) {
  const db = useDb();
  const { manager } = useSync();
  const account = useLiveQuery(async () => (await db.account.get('me')) ?? null, [db]);
  const [f, setF] = useState({ user: '', pw: '', pw2: '', current: '', recovery: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);

  if (!manager || account === undefined) return null;
  const api = manager.api;
  const username = f.user || (mode === 'login' ? (account?.username ?? '') : '');

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF((s) => ({ ...s, [k]: e.target.value }));
    setError('');
  };

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    void manager.syncNow();
    onDone();
  };

  // Paso final al crear la cuenta: mostrar la clave de recuperación una sola vez.
  if (recoveryKey) return <RecoveryKeyStep recoveryKey={recoveryKey} onDone={finish} />;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      switch (mode) {
        case 'register': {
          validateUsername(f.user);
          validateNewPassword(f.pw, f.pw2);
          const { recoveryKey } = await signUp(db, api, f.user, f.pw);
          setRecoveryKey(recoveryKey);
          return;
        }
        case 'login':
          await signIn(db, api, username, f.pw);
          return finish();
        case 'recover':
          validateNewPassword(f.pw, f.pw2);
          await recoverAccount(db, api, f.user, f.recovery, f.pw);
          return finish();
        case 'change-password':
          validateNewPassword(f.pw, f.pw2);
          await changeAccountPassword(db, api, f.current, f.pw);
          return onDone();
        case 'delete':
          await deleteRemoteAccount(db, api, f.current);
          return onDone();
      }
    });
  };

  const newPasswordFields = (
    <>
      <Field
        label={mode === 'register' ? 'Contraseña' : 'Contraseña nueva'}
        type="password"
        autoComplete="new-password"
        value={f.pw}
        onChange={set('pw')}
        hint={`Al menos ${MIN_ACCOUNT_PASSWORD} caracteres. Una frase de varias palabras es lo mejor.`}
      />
      <Field
        label="Repite la contraseña"
        type="password"
        autoComplete="new-password"
        value={f.pw2}
        onChange={set('pw2')}
      />
    </>
  );

  const submitLabel: Record<Mode, string> = {
    register: 'Crear cuenta',
    login: 'Entrar',
    recover: 'Cambiar contraseña y entrar',
    'change-password': 'Cambiar contraseña',
    delete: 'Borrar cuenta del servidor',
  };
  const busyLabel = mode === 'register' ? 'Generando claves…' : 'Comprobando…';

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {mode === 'register' && (
        <Note>
          Tu contraseña cifra los datos en este dispositivo y nunca se envía. Si la olvidas, solo
          podrás recuperar los datos con la clave de recuperación que verás a continuación.
        </Note>
      )}
      {mode === 'delete' && (
        <Note warn>
          Se borrarán del servidor todos tus datos y fotos cifrados. En este dispositivo se
          conservan. No se puede deshacer.
        </Note>
      )}

      {(mode === 'register' || mode === 'login' || mode === 'recover') && (
        <Field
          label="Usuario"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={set('user')}
          hint={mode === 'register' ? 'No uses tu nombre real ni tu correo.' : undefined}
        />
      )}
      {mode === 'login' && (
        <Field
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          value={f.pw}
          onChange={set('pw')}
        />
      )}
      {mode === 'recover' && (
        <Field
          label="Clave de recuperación"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="XXXXX-XXXXX-…"
          value={f.recovery}
          onChange={set('recovery')}
          className={`${inputCls} font-mono text-sm`}
        />
      )}
      {(mode === 'change-password' || mode === 'delete') && (
        <Field
          label={mode === 'change-password' ? 'Contraseña actual' : 'Tu contraseña'}
          type="password"
          autoComplete="current-password"
          value={f.current}
          onChange={set('current')}
        />
      )}
      {(mode === 'register' || mode === 'recover' || mode === 'change-password') &&
        newPasswordFields}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className={mode === 'delete' ? dangerCls : primaryCls}>
        {busy && <LoaderCircle size={18} className="animate-spin" aria-hidden />}
        {busy ? busyLabel : submitLabel[mode]}
      </button>

      {mode === 'login' && (
        <p className="text-center text-sm">
          <Link to="../recover" relative="path" replace className="text-accent">
            ¿Has olvidado la contraseña?
          </Link>
        </p>
      )}
    </form>
  );
}

function Note({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return (
    <p
      className={`flex gap-2 rounded-lg p-3 text-sm ${warn ? 'bg-warn-bg text-warn' : 'bg-neutral-bg'}`}
    >
      {warn && <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

function RecoveryKeyStep({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const checkId = useId();
  return (
    <div className="flex flex-col gap-3">
      <Note warn>
        Guarda esta clave de recuperación en un sitio seguro (un gestor de contraseñas o en papel).
        Es la única forma de recuperar tus datos si olvidas la contraseña. No se volverá a mostrar.
      </Note>
      <output
        aria-label="Clave de recuperación"
        className="block select-all rounded-lg border border-line bg-page p-3 text-center font-mono text-sm leading-relaxed break-all"
      >
        {recoveryKey}
      </output>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard?.writeText(recoveryKey);
          setCopied(true);
        }}
        className="flex h-10 items-center justify-center gap-2 rounded-lg border border-line active:bg-neutral-bg"
      >
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        {copied ? 'Copiada' : 'Copiar clave'}
      </button>
      <label htmlFor={checkId} className="flex items-center gap-2 text-sm">
        <input
          id={checkId}
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="size-5"
        />
        La he guardado en un lugar seguro
      </label>
      <button
        type="button"
        disabled={!saved}
        onClick={onDone}
        className={`${primaryCls} disabled:opacity-40`}
      >
        Continuar
      </button>
    </div>
  );
}
