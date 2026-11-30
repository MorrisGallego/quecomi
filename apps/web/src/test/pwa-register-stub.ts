import { useState } from 'react';

/** Sustituto de `virtual:pwa-register/react` en los tests (no hay service worker en jsdom). */
export function useRegisterSW() {
  const needRefresh = useState(false);
  const offlineReady = useState(false);
  return { needRefresh, offlineReady, updateServiceWorker: async () => {} };
}
