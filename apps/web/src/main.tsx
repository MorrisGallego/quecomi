import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { db, requestPersistentStorage } from './db/db';
import './index.css';
// Escucha `beforeinstallprompt` desde el arranque, antes de montar React.
import './lib/install';
import { httpApi } from './sync/api';
import { SyncManager } from './sync/manager';
import { SyncProvider } from './sync/SyncContext';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró #root');

void requestPersistentStorage();

const sync = new SyncManager(db, httpApi());
sync.start();

createRoot(root).render(
  <StrictMode>
    <SyncProvider manager={sync}>
      <App />
    </SyncProvider>
  </StrictMode>,
);
