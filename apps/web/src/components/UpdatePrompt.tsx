import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useEffect } from 'react';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Avisos del service worker:
 * - "Lista para usar sin conexión" la primera vez que se cachea la app.
 * - "Nueva versión" cuando hay una actualización; se aplica solo si la persona acepta.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      // Busca actualizaciones periódicamente mientras la app está abierta.
      setInterval(() => {
        if (navigator.onLine) void registration.update();
      }, UPDATE_CHECK_MS);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    const t = setTimeout(() => setOfflineReady(false), 6000);
    return () => clearTimeout(t);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh && !offlineReady) return null;

  return (
    <div
      role="status"
      className="mx-3 mb-2 flex items-center gap-3 rounded-xl border border-line bg-card p-3 text-sm shadow-lg"
    >
      {needRefresh ? (
        <>
          <RefreshCw size={18} className="shrink-0 text-accent" aria-hidden />
          <span className="flex-1">Hay una nueva versión disponible.</span>
          <button
            type="button"
            onClick={() => void updateServiceWorker(true)}
            className="rounded-lg bg-primary px-3 py-1.5 font-medium text-on-primary"
          >
            Actualizar
          </button>
          <button
            type="button"
            aria-label="Más tarde"
            onClick={() => setNeedRefresh(false)}
            className="-mr-1 rounded-full p-1 text-ink-muted"
          >
            <X size={18} />
          </button>
        </>
      ) : (
        <>
          <WifiOff size={18} className="shrink-0 text-ok" aria-hidden />
          <span className="flex-1">Lista para usar sin conexión.</span>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setOfflineReady(false)}
            className="-mr-1 rounded-full p-1 text-ink-muted"
          >
            <X size={18} />
          </button>
        </>
      )}
    </div>
  );
}
