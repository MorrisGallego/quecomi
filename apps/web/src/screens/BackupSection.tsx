import { WrongPasswordError } from '@diet/crypto';
import { toLocalDate } from '@diet/shared';
import { DatabaseBackup, Download, LoaderCircle, Lock, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Switch } from '../components/Switch';
import { useDb } from '../db/DbContext';
import { backupFileName, createBackup, importBackup, parseBackup } from '../lib/backup';
import {
  decryptBackupJson,
  type EncryptedBackupFile,
  encryptBackupJson,
  MIN_BACKUP_PASSWORD,
  parseEncryptedBackup,
} from '../lib/backupCrypto';
import { downloadFile } from '../lib/files';

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; text: string }
  | { kind: 'ok'; text: string }
  | { kind: 'error'; text: string };

type View = { kind: 'menu' } | { kind: 'export' } | { kind: 'unlock'; file: EncryptedBackupFile };

const inputCls = 'h-10 w-full rounded-lg border border-line bg-page px-3 text-base';
const btnCls =
  'flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-line active:bg-neutral-bg disabled:opacity-50';
const primaryCls =
  'flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-primary font-medium text-on-primary disabled:opacity-50';

/** Exportar e importar todos los datos en un archivo, cifrado con contraseña por defecto. */
export function BackupSection() {
  const db = useDb();
  const ids = { pw: useId(), pw2: useId(), unlock: useId() };
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [view, setView] = useState<View>({ kind: 'menu' });
  const [encrypt, setEncrypt] = useState(true);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [formError, setFormError] = useState('');

  const busy = status.kind === 'busy';
  const reset = () => {
    setView({ kind: 'menu' });
    setPw('');
    setPw2('');
    setFormError('');
  };

  const onExport = async () => {
    if (encrypt) {
      if (pw.length < MIN_BACKUP_PASSWORD) {
        setFormError(`Usa al menos ${MIN_BACKUP_PASSWORD} caracteres.`);
        return;
      }
      if (pw !== pw2) {
        setFormError('Las contraseñas no coinciden.');
        return;
      }
    }
    setFormError('');
    setStatus({ kind: 'busy', text: encrypt ? 'Cifrando copia…' : 'Preparando copia…' });
    try {
      const json = JSON.stringify(await createBackup(db));
      const content = encrypt ? await encryptBackupJson(json, pw) : json;
      const file = new File([content], backupFileName(toLocalDate(new Date())), {
        type: 'application/json',
      });
      downloadFile(file);
      const mb = file.size / 1024 / 1024;
      setStatus({
        kind: 'ok',
        text: `Copia ${encrypt ? 'cifrada ' : ''}descargada (${mb < 1 ? '<1' : Math.round(mb)} MB).${
          encrypt ? ' Sin la contraseña no se podrá abrir.' : ''
        }`,
      });
      reset();
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo crear la copia.',
      });
    }
  };

  const runImport = async (json: string) => {
    const { imported, skipped } = await importBackup(db, parseBackup(json));
    setStatus({
      kind: 'ok',
      text:
        imported === 0
          ? 'Ya tenías todos estos datos.'
          : `${imported} ${imported === 1 ? 'dato importado' : 'datos importados'}${
              skipped ? ` (${skipped} ya estaban al día)` : ''
            }.`,
    });
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    reset();
    try {
      const text = await file.text();
      const encrypted = parseEncryptedBackup(text);
      if (encrypted) {
        setStatus({ kind: 'idle' });
        setView({ kind: 'unlock', file: encrypted });
        return;
      }
      setStatus({ kind: 'busy', text: 'Importando…' });
      await runImport(text);
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo importar la copia.',
      });
    }
  };

  const onUnlock = async () => {
    if (view.kind !== 'unlock') return;
    if (!pw) {
      setFormError('Escribe la contraseña de la copia.');
      return;
    }
    setFormError('');
    setStatus({ kind: 'busy', text: 'Descifrando…' });
    try {
      const json = await decryptBackupJson(view.file, pw);
      await runImport(json);
      reset();
    } catch (err) {
      if (err instanceof WrongPasswordError) {
        setStatus({ kind: 'idle' });
        setFormError('Contraseña incorrecta.');
      } else {
        setStatus({
          kind: 'error',
          text: err instanceof Error ? err.message : 'No se pudo importar la copia.',
        });
      }
    }
  };

  return (
    <section aria-labelledby="backup-title" className="mt-6">
      <h2 id="backup-title" className="mb-2 font-medium">
        Copia de seguridad
      </h2>
      <div className="rounded-xl border border-line bg-card p-3 text-sm">
        <p className="flex gap-2">
          <DatabaseBackup size={18} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden />
          <span>
            Guarda todos tus datos, fotos incluidas, en un archivo para cambiar de móvil o tener una
            copia.
          </span>
        </p>

        {view.kind === 'menu' && (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setStatus({ kind: 'idle' });
                setView({ kind: 'export' });
              }}
              disabled={busy}
              className={btnCls}
            >
              <Download size={16} aria-hidden /> Exportar copia
            </button>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className={btnCls}
            >
              <Upload size={16} aria-hidden /> Importar copia
            </button>
          </div>
        )}

        {view.kind === 'export' && (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void onExport();
            }}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Lock size={16} aria-hidden /> Cifrar con contraseña
              </span>
              <Switch label="Cifrar con contraseña" checked={encrypt} onChange={setEncrypt} />
            </div>
            {encrypt ? (
              <>
                <label htmlFor={ids.pw} className="sr-only">
                  Contraseña de la copia
                </label>
                <input
                  id={ids.pw}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Contraseña de la copia"
                  value={pw}
                  onChange={(e) => {
                    setPw(e.target.value);
                    setFormError('');
                  }}
                  className={inputCls}
                />
                <label htmlFor={ids.pw2} className="sr-only">
                  Repite la contraseña
                </label>
                <input
                  id={ids.pw2}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repite la contraseña"
                  value={pw2}
                  onChange={(e) => {
                    setPw2(e.target.value);
                    setFormError('');
                  }}
                  className={inputCls}
                />
                <p className="text-xs text-ink-muted">
                  Si la olvidas, la copia no se podrá recuperar.
                </p>
              </>
            ) : (
              <p className="text-xs text-warn">
                Sin cifrar, cualquiera que tenga el archivo podrá ver tus datos y fotos.
              </p>
            )}
            {formError && (
              <p role="alert" className="text-danger">
                {formError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={reset} disabled={busy} className={btnCls}>
                Cancelar
              </button>
              <button type="submit" disabled={busy} className={primaryCls}>
                <Download size={16} aria-hidden /> Descargar
              </button>
            </div>
          </form>
        )}

        {view.kind === 'unlock' && (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void onUnlock();
            }}
          >
            <p className="flex items-center gap-2">
              <Lock size={16} aria-hidden /> Esta copia está cifrada.
            </p>
            <label htmlFor={ids.unlock} className="sr-only">
              Contraseña de la copia
            </label>
            <input
              id={ids.unlock}
              type="password"
              autoComplete="current-password"
              placeholder="Contraseña de la copia"
              value={pw}
              onChange={(e) => {
                setPw(e.target.value);
                setFormError('');
              }}
              className={inputCls}
            />
            {formError && (
              <p role="alert" className="text-danger">
                {formError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={reset} disabled={busy} className={btnCls}>
                Cancelar
              </button>
              <button type="submit" disabled={busy} className={primaryCls}>
                <Upload size={16} aria-hidden /> Importar
              </button>
            </div>
          </form>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="application/json,.json"
          onChange={onPickFile}
          hidden
          data-testid="backup-input"
        />

        {status.kind !== 'idle' && (
          <p
            role={status.kind === 'error' ? 'alert' : 'status'}
            className={`mt-2 flex items-center gap-2 ${
              status.kind === 'error'
                ? 'text-danger'
                : status.kind === 'ok'
                  ? 'text-ok'
                  : 'text-ink-muted'
            }`}
          >
            {busy && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
            {status.text}
          </p>
        )}
      </div>
    </section>
  );
}
