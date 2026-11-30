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
