import { useSyncExternalStore } from 'react';

/** Evento no estándar de Chromium para ofrecer la instalación. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** Ya se ejecuta como app instalada. */
  | { kind: 'installed' }
  /** Chromium (Android, escritorio): se puede lanzar el diálogo nativo. */
  | { kind: 'prompt'; install: () => Promise<boolean> }
  /** iOS/iPadOS Safari: solo se puede instalar desde el menú Compartir. */
  | { kind: 'ios' }
  /** Otro navegador: se instala desde su menú (o no lo admite). */
  | { kind: 'manual' };

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

// El evento puede llegar antes de que React monte: se escucha al importar el módulo.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

export function isStandalone(): boolean {
  return (
    installedNow ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOS(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): boolean {
  // iPadOS se identifica como Mac, pero con pantalla táctil.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

async function install(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null;
  notify();
  return outcome === 'accepted';
}

function snapshot(): InstallState {
  if (isStandalone()) return INSTALLED;
  if (deferred) return PROMPT;
  if (isIOS()) return IOS;
  return MANUAL;
}

// Objetos estables para que useSyncExternalStore no vuelva a renderizar sin cambios.
const INSTALLED: InstallState = { kind: 'installed' };
const PROMPT: InstallState = { kind: 'prompt', install };
const IOS: InstallState = { kind: 'ios' };
const MANUAL: InstallState = { kind: 'manual' };

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    snapshot,
    () => MANUAL,
  );
}
