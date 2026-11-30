import { createContext, type ReactNode, useContext, useSyncExternalStore } from 'react';
import type { SyncManager, SyncStatus } from './manager';

const SyncContext = createContext<SyncManager | null>(null);

export function SyncProvider({ manager, children }: { manager: SyncManager; children: ReactNode }) {
  return <SyncContext.Provider value={manager}>{children}</SyncContext.Provider>;
}

const OFF: SyncStatus = { phase: 'off' };
const noop = () => () => {};

/** Gestor de sincronización y su estado; `null` si la app no tiene servidor configurado. */
export function useSync(): { manager: SyncManager | null; status: SyncStatus } {
  const manager = useContext(SyncContext);
  const status = useSyncExternalStore(
    manager?.subscribe ?? noop,
    manager?.getStatus ?? (() => OFF),
    () => OFF,
  );
  return { manager, status };
}
