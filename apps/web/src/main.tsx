import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { db } from './db/db';
import { requestPersistentStorage } from './lib/storage';
import './index.css';
// Escucha `beforeinstallprompt` desde el arranque, antes de montar React.
import './lib/install';
import { pushHttp } from './push/client';
import { startPushController } from './push/controller';
import { httpApi } from './sync/api';
import { SyncManager } from './sync/manager';
import { SyncProvider } from './sync/SyncContext';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró #root');

// `/compartido/` es la ruta de los primeros enlaces, ya enviados.
if (/^\/(shared|compartido)\//.test(window.location.pathname)) {
  // Enlace compartido (lo abre otra persona): solo lectura, sin base de datos
  // local, sincronización ni avisos.
  void import('./share/SharedView').then(({ SharedView }) =>
    createRoot(root).render(
      <StrictMode>
        <SharedView path={window.location.pathname} hash={window.location.hash} />
      </StrictMode>,
    ),
  );
} else {
  void requestPersistentStorage();

  const sync = new SyncManager(db, httpApi());
  sync.start();
  startPushController(db, pushHttp());

  createRoot(root).render(
    <StrictMode>
      <SyncProvider manager={sync}>
        <App />
      </SyncProvider>
    </StrictMode>,
  );
}
