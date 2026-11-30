import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { requestPersistentStorage } from './db/db';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró #root');

void requestPersistentStorage();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
