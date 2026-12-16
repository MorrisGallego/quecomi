import { useSyncExternalStore } from 'react';

/**
 * Enlaces creados desde este dispositivo, para volver a copiarlos o revocarlos.
 * Se guardan solo aquí (no se sincronizan): incluyen la clave del enlace.
 */
export interface SavedShare {
  id: string;
  secret: string;
  url: string;
  from: string;
  to: string;
  createdAt: number;
  expiresAt: number;
}

const KEY = 'diet-tracker:shares';
const listeners = new Set<() => void>();
let cache: { raw: string | null; list: SavedShare[] } = { raw: null, list: [] };

function read(): SavedShare[] {
  const raw = localStorage.getItem(KEY);
  if (raw === cache.raw) return cache.list;
  let list: SavedShare[] = [];
  try {
    list = raw ? (JSON.parse(raw) as SavedShare[]) : [];
  } catch {}
  cache = { raw, list };
  return list;
}

function write(list: SavedShare[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  for (const l of listeners) l();
}

export function saveShare(s: SavedShare) {
  write([s, ...read().filter((x) => x.id !== s.id)]);
}

export function forgetShare(id: string) {
  write(read().filter((x) => x.id !== id));
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
};

export function useSavedShares(): SavedShare[] {
  const list = useSyncExternalStore(subscribe, read);
  const now = Date.now();
  return list.filter((s) => s.expiresAt > now);
}
