/// <reference lib="webworker" />
import type { PushPayload } from '@diet/shared';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { db } from './db/db';
import { composeNotification } from './push/schedule';
import { daySnapshot, targetForKey } from './push/snapshot';

declare const self: ServiceWorkerGlobalScope;

// ─── Offline: precaché de la app y navegación SPA ────────────────────────────

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }),
);

// La app pide activar la versión nueva cuando la persona pulsa "Actualizar".
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// ─── Recordatorios ───────────────────────────────────────────────────────────
//
// El servidor solo envía una clave aleatoria y la fecha. El texto se compone aquí,
// con los datos del dispositivo: el servidor nunca sabe qué comida es ni qué falta.

self.addEventListener('push', (event) => {
  let payload: PushPayload | null = null;
  try {
    payload = event.data?.json() as PushPayload;
  } catch {
    payload = null;
  }
  event.waitUntil(
    (async () => {
      const today = new Date();
      const date =
        payload?.date ??
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      let text: ReturnType<typeof composeNotification>;
      try {
        const d = db;
        const [target, day] = await Promise.all([
          payload?.key ? targetForKey(d, payload.key) : null,
          daySnapshot(d, date),
        ]);
        text = composeNotification(target, day, !!payload?.test);
      } catch {
        text = {
          title: 'Diario de comidas',
          body: 'Toca para registrar tus comidas.',
          url: `/dia/${date}`,
          tag: 'fallback',
        };
      }
      // Siempre se muestra algo: los navegadores lo exigen para cada push.
      await self.registration.showNotification(text.title, {
        body: text.body,
        tag: text.tag,
        icon: '/pwa-192x192.png',
        badge: '/pwa-64x64.png',
        lang: 'es',
        data: { url: text.url },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data?.url as string) ?? '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = all.find((c) => new URL(c.url).origin === self.location.origin);
      if (client) {
        await client.focus();
        await client.navigate(url);
      } else {
        await self.clients.openWindow(url);
      }
    })(),
  );
});
