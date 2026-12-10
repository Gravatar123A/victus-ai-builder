import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './state/app';
import './index.css';

/**
 * Standalone SPA entry (`index.html` → `#root`). The panel-tab / iframe integration uses the IIFE
 * bundle (`src/mount.tsx`) instead, so this file is only for hosting the UI on its own.
 */
const el = document.getElementById('root');
if (!el) {
  throw new Error('Victus Builder UI: #root element not found');
}

createRoot(el).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
