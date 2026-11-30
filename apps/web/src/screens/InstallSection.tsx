import { CircleCheck, Download, Share, SquarePlus } from 'lucide-react';
import { useState } from 'react';
import { useInstallState } from '../lib/install';
import { requestPersistentStorage } from '../lib/storage';

/** Instalar la app en la pantalla de inicio (necesario en iPhone para recibir avisos). */
export function InstallSection() {
  const state = useInstallState();
  const [busy, setBusy] = useState(false);

  return (
    <section aria-labelledby="install-title" className="mt-6">
      <h2 id="install-title" className="mb-2 font-medium">
        App en el móvil
      </h2>
      <div className="rounded-xl border border-line bg-card p-3 text-sm">
        {state.kind === 'installed' && (
          <p className="flex items-center gap-2">
            <CircleCheck size={18} className="shrink-0 text-ok" aria-hidden />
            Estás usando la app instalada.
          </p>
        )}

        {state.kind === 'prompt' && (
          <div className="flex items-center gap-3">
            <p className="flex-1">
              Instálala para abrirla desde la pantalla de inicio, usarla sin conexión y proteger tus
              datos.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                if (await state.install()) void requestPersistentStorage();
                setBusy(false);
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 font-medium text-on-primary"
            >
              <Download size={16} aria-hidden /> Instalar
            </button>
          </div>
        )}

        {state.kind === 'ios' && (
          <>
            <p>Instálala para usarla sin conexión, proteger tus datos y recibir recordatorios:</p>
            <ol className="mt-2 flex flex-col gap-1.5 text-ink-muted">
              <li className="flex items-center gap-2">
                <span className="w-4 text-ink">1.</span> Abre esta página en Safari.
              </li>
              <li className="flex items-center gap-2">
                <span className="w-4 text-ink">2.</span> Pulsa
                <Share size={16} className="text-accent" aria-hidden /> Compartir.
              </li>
              <li className="flex items-center gap-2">
                <span className="w-4 text-ink">3.</span> Elige
                <SquarePlus size={16} className="text-ink" aria-hidden /> «Añadir a pantalla de
                inicio».
              </li>
            </ol>
          </>
        )}

        {state.kind === 'manual' && (
          <p className="text-ink-muted">
            Para instalarla, abre el menú del navegador y elige «Instalar app» o «Añadir a pantalla
            de inicio».
          </p>
        )}
      </div>
    </section>
  );
}
