import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './design/tokens.css';
import './styles.css';
import { App } from './App';

// A share link (/s/:id#key) opens only that one entry: no journal, no sign-in, no sync.
const SHARED = /^\/s\/[A-Za-z0-9_-]+\/?$/.test(location.pathname);
const root = createRoot(document.getElementById('root')!);
const GUIDE = /^\/guide\/?$/.test(location.pathname); // how to use seouk26, readable signed out
const LOGIN = /^\/login\/?$/.test(location.pathname); // e-mail → code, on seouk26.com
if (LOGIN) void import('./components/Login').then(({ Login }) => root.render(<StrictMode><Login /></StrictMode>));
else if (SHARED) void import('./components/SharedView').then(({ SharedView }) => root.render(<StrictMode><SharedView /></StrictMode>));
else if (GUIDE) void import('./components/Guide').then(({ Guide }) => root.render(<StrictMode><Guide /></StrictMode>));
else root.render(<StrictMode><App /></StrictMode>);

// PWA: offline app shell. Only in production builds, so dev never serves stale code.
if (!SHARED && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
}

// HabitStack reminders: keep the server's reminder times in step with the habits.
if (!SHARED && !GUIDE && !LOGIN) void import('./lib/push').then((p) => p.startPushSync());

// Test hook for tests/features.cjs: only when this browser profile opted in.
if (!SHARED && localStorage.getItem('sk:test') === '1') {
  void Promise.all([import('./lib/store'), import('./lib/search'), import('./lib/ai'), import('./lib/vec'), import('./lib/habitStore'), import('./lib/habits'), import('./lib/push'), import('./lib/habitAi'), import('./lib/tasks'), import('./lib/overviewStore'), import('./lib/ask'), import('./lib/community')]).then(([s, q, ai, v, hs, hl, pu, ha, tk, ov, ak, cm]) => {
    (window as unknown as { __sk: unknown }).__sk = {
      createNote: s.createNote, createFolder: s.createFolder, save: s.save, getState: s.getState, syncNow: s.syncNow, search: q.search,
      addMedia: s.addMedia, setAi: ai.setAi, kick: ai.kick, semantic: v.semantic, refreshIndex: v.refreshIndex, indexSize: v.indexSize,
      habits: { ...hs, ...hl, scheduleFor: pu.scheduleFor, reminderId: pu.reminderId, syncSchedule: pu.syncSchedule, suggestSteps: ha.suggestSteps },
      tasks: tk,
      extraId: ov.extraId,
      ask: { storyEntries: ak.storyEntries, localAnswer: ak.localAnswer },
      community: cm,
    };
  });
}
