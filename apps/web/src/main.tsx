import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { requestPersistentStorage } from './db/db';
import './index.css';
// Escucha `beforeinstallprompt` desde el arranque, antes de montar React.
import './lib/install';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró #root');

void requestPersistentStorage();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
