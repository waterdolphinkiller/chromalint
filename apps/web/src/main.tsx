import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/studio.css';
import { App } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

// Register offline-first PWA service worker cleanly in production builds
if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal in sandboxed or HTTP non-localhost environments
    });
  });
}
