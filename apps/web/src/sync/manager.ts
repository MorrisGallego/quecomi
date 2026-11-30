import { liveQuery, type Subscription } from 'dexie';
import { type DietDB, SYNCED_TABLES } from '../db/db';
import { type Api, ApiError, NetworkError } from './api';
import { syncOnce } from './engine';

export type SyncStatus =
  | { phase: 'off' }
  | { phase: 'idle'; lastSyncAt?: number }
  | { phase: 'syncing'; lastSyncAt?: number }
  | { phase: 'offline'; lastSyncAt?: number }
  | { phase: 'error'; message: string; lastSyncAt?: number }
  | { phase: 'needsLogin' };

const PERIODIC_MS = 5 * 60_000;
const AFTER_CHANGE_MS = 2_000;

/**
 * Coordina la sincronización en segundo plano: una sola pasada a la vez,
 * y se dispara al arrancar, al recuperar la conexión, al volver a la app,
 * tras cambios locales (con un pequeño retardo) y cada pocos minutos.
 */
export class SyncManager {
  private status: SyncStatus = { phase: 'off' };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stops: (() => void)[] = [];

  constructor(
    readonly db: DietDB,
    readonly api: Api,
  ) {}

  getStatus = () => this.status;

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  private set(s: SyncStatus) {
    this.status = s;
    for (const l of this.listeners) l();
  }

  private lastSyncAt() {
    return 'lastSyncAt' in this.status ? this.status.lastSyncAt : undefined;
  }

  start(): void {
    if (this.stops.length) return;
    const onOnline = () => this.request(0);
    const onVisible = () => document.visibilityState === 'visible' && this.request(0);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const interval = setInterval(() => this.request(0), PERIODIC_MS);

    // Cambios locales pendientes → sincroniza poco después.
    const dirty: Subscription = liveQuery(() =>
      Promise.all(SYNCED_TABLES.map((t) => this.db.table(t).where('_dirty').equals(1).count())),
    ).subscribe((counts) => {
      if (counts.some((n) => n > 0)) this.request(AFTER_CHANGE_MS);
    });

    this.stops.push(
      () => window.removeEventListener('online', onOnline),
      () => document.removeEventListener('visibilitychange', onVisible),
      () => clearInterval(interval),
      () => dirty.unsubscribe(),
    );
    this.request(0);
  }

  stop(): void {
    for (const s of this.stops.splice(0)) s();
    clearTimeout(this.timer);
  }

  /** Programa una sincronización (las peticiones seguidas se agrupan). */
  request(delayMs: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.syncNow(), delayMs);
  }

  /** Sincroniza ya. Si hay una pasada en curso, se repite al terminar. */
  async syncNow(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        this.request(500);
      }
    });
    return this.running;
  }

  private async run() {
    const acc = await this.db.account.get('me');
    if (!acc) return this.set({ phase: 'off' });
    if (acc.needsLogin) return this.set({ phase: 'needsLogin' });
    const lastSyncAt = acc.lastSyncAt ?? this.lastSyncAt();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this.set({ phase: 'offline', lastSyncAt });
    }
    this.set({ phase: 'syncing', lastSyncAt });
    try {
      await syncOnce(this.db, this.api, acc);
      this.set({ phase: 'idle', lastSyncAt: Date.now() });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await this.db.account.update('me', { needsLogin: true });
        this.set({ phase: 'needsLogin' });
      } else if (err instanceof NetworkError) {
        this.set({ phase: 'offline', lastSyncAt });
      } else {
        console.error('Error de sincronización', err);
        this.set({
          phase: 'error',
          message: err instanceof Error ? err.message : 'Error desconocido',
          lastSyncAt,
        });
      }
    }
  }
}
