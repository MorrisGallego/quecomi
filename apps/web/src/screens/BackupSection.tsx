import { toLocalDate } from '@diet/shared';
import { DatabaseBackup, Download, LoaderCircle, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useDb } from '../db/DbContext';
import { backupFileName, createBackup, importBackup, parseBackup } from '../lib/backup';
import { downloadFile } from '../lib/files';

type Status =
  | { kind: 'idle' }
  | { kind: 'busy'; text: string }
  | { kind: 'ok'; text: string }
  | { kind: 'error'; text: string };

/** Exportar e importar todos los datos en un archivo (para cambiar de móvil o guardar una copia). */
export function BackupSection() {
  const db = useDb();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const onExport = async () => {
    setStatus({ kind: 'busy', text: 'Preparando copia…' });
    try {
      const backup = await createBackup(db);
      const file = new File([JSON.stringify(backup)], backupFileName(toLocalDate(new Date())), {
        type: 'application/json',
      });
      downloadFile(file);
      const mb = file.size / 1024 / 1024;
      setStatus({
        kind: 'ok',
        text: `Copia descargada (${mb < 1 ? '<1' : Math.round(mb)} MB).`,
      });
    } catch {
      setStatus({ kind: 'error', text: 'No se pudo crear la copia.' });
    }
  };

  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus({ kind: 'busy', text: 'Importando…' });
    try {
      const backup = parseBackup(await file.text());
      const { imported, skipped } = await importBackup(db, backup);
      setStatus({
        kind: 'ok',
        text:
          imported === 0
            ? 'Ya tenías todos estos datos.'
            : `${imported} ${imported === 1 ? 'dato importado' : 'datos importados'}${
                skipped ? ` (${skipped} ya estaban al día)` : ''
              }.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo importar la copia.',
      });
    }
  };

  const busy = status.kind === 'busy';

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
            copia.{' '}
            <span className="text-ink-muted">
              El archivo no va cifrado: guárdalo en un lugar privado.
            </span>
          </span>
        </p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onExport}
            disabled={busy}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-line active:bg-neutral-bg disabled:opacity-50"
          >
            <Download size={16} aria-hidden /> Exportar copia
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-line active:bg-neutral-bg disabled:opacity-50"
          >
            <Upload size={16} aria-hidden /> Importar copia
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/json,.json"
            onChange={onImport}
            hidden
            data-testid="backup-input"
          />
        </div>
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
