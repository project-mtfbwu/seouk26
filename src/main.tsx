import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './design/tokens.css';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// PWA: offline app shell. Only in production builds, so dev never serves stale code.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
}

// HabitStack reminders: keep the server's reminder times in step with the habits.
void import('./lib/push').then((p) => p.startPushSync());

// Test hook for tests/features.cjs: only when this browser profile opted in.
if (localStorage.getItem('sk:test') === '1') {
  void Promise.all([import('./lib/store'), import('./lib/search'), import('./lib/ai'), import('./lib/vec'), import('./lib/habitStore'), import('./lib/habits'), import('./lib/push'), import('./lib/habitAi'), import('./lib/tasks')]).then(([s, q, ai, v, hs, hl, pu, ha, tk]) => {
    (window as unknown as { __sk: unknown }).__sk = {
      createNote: s.createNote, createFolder: s.createFolder, save: s.save, getState: s.getState, syncNow: s.syncNow, search: q.search,
      addMedia: s.addMedia, setAi: ai.setAi, kick: ai.kick, semantic: v.semantic, refreshIndex: v.refreshIndex, indexSize: v.indexSize,
      habits: { ...hs, ...hl, scheduleFor: pu.scheduleFor, reminderId: pu.reminderId, syncSchedule: pu.syncSchedule, suggestSteps: ha.suggestSteps },
      tasks: tk,
    };
  });
}
