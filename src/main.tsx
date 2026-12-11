import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design/tokens.css';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// PWA: offline app shell. Only in production builds, so dev never serves stale code.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
}

// Test hook for tests/features.cjs: only when this browser profile opted in.
if (localStorage.getItem('sk:test') === '1') {
  void import('./lib/store').then((s) => { (window as unknown as { __sk: unknown }).__sk = { createNote: s.createNote, save: s.save, getState: s.getState }; });
}
