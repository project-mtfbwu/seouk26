/** Tiny hash router, so the phone back gesture and the PWA back button work. */
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'journal'; filter?: 'all' | 'text' | 'voice' | 'video' }
  | { name: 'notes'; filter?: 'all' | 'starred' | 'archive' | 'trash' }
  | { name: 'folder'; id: string }
  | { name: 'tasks'; list?: string }
  | { name: 'task'; list: string; id: string }
  | { name: 'ask'; view?: 'overview' | 'chat'; id?: string; q?: string }
  | { name: 'habits'; day?: string }
  | { name: 'habit'; id: string }
  | { name: 'habit-edit'; id: string }
  | { name: 'search'; q?: string }
  | { name: 'settings' }
  | { name: 'admin' }
  | { name: 'tags' }
  | { name: 'calendar'; view?: 'month' | 'upcoming' | 'year'; day?: string }
  | { name: 'tag'; tag: string }
  | { name: 'item'; id: string }
  | { name: 'share'; period?: 'today' | 'week' }
  | { name: 'community'; view?: CView; id?: string };

export type CView = 'following' | 'everyone' | 'groups' | 'ask' | 'people' | 'notices' | 'profile' | 'person' | 'post' | 'group' | 'compose' | 'new-group';
const CVIEWS: CView[] = ['following', 'everyone', 'groups', 'ask', 'people', 'notices', 'profile', 'person', 'post', 'group', 'compose', 'new-group'];

export function parse(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [a, b] = path.split('/');
  const q = new URLSearchParams(query);
  switch (a) {
    case 'notes': return { name: 'notes', filter: (b as 'starred' | 'archive' | 'trash') || 'all' };
    case 'folder': return b ? { name: 'folder', id: b } : { name: 'notes' };
    case 'tasks': return { name: 'tasks', list: b || undefined };
    case 'task': { const c = path.split('/')[2]; return b && c ? { name: 'task', list: b, id: c } : { name: 'tasks' }; }
    case 'ask': return { name: 'ask', view: b === 'chat' ? 'chat' : 'overview', id: (b === 'chat' && path.split('/')[2]) || undefined, q: q.get('q') ?? undefined };
    case 'habits': return { name: 'habits', day: q.get('d') ?? undefined };
    case 'habit': return b ? { name: 'habit', id: b } : { name: 'habits' };
    case 'habit-edit': return { name: 'habit-edit', id: b || 'new' };
    case 'search': return { name: 'search', q: q.get('q') ?? '' };
    case 'settings': return { name: 'settings' };
    case 'admin': return { name: 'admin' };
    case 'tags': return { name: 'tags' };
    case 'calendar': return { name: 'calendar', view: (b as 'upcoming' | 'year') || 'month', day: q.get('d') ?? undefined };
    case 'tag': return b ? { name: 'tag', tag: decodeURIComponent(b) } : { name: 'tags' };
    case 'item': return b ? { name: 'item', id: b } : { name: 'journal' };
    case 'share': return { name: 'share', period: b === 'week' ? 'week' : 'today' };
    case 'community': {
      if (b?.startsWith('@')) return { name: 'community', view: 'person', id: decodeURIComponent(b.slice(1)) };
      const view = CVIEWS.includes(b as CView) ? b as CView : 'following';
      const id = path.split('/')[2] || q.get('from') || undefined;
      return { name: 'community', view, id: id ? decodeURIComponent(id) : undefined };
    }
    default: return { name: 'journal', filter: (b as 'text' | 'voice' | 'video') || 'all' };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'journal': return `#/${r.filter && r.filter !== 'all' ? `journal/${r.filter}` : ''}`;
    case 'notes': return `#/notes${r.filter && r.filter !== 'all' ? `/${r.filter}` : ''}`;
    case 'search': return `#/search${r.q ? `?q=${encodeURIComponent(r.q)}` : ''}`;
    case 'item': return `#/item/${r.id}`;
    case 'share': return `#/share${r.period === 'week' ? '/week' : ''}`;
    case 'community': return r.view === 'person' && r.id ? `#/community/@${encodeURIComponent(r.id)}` : `#/community${r.view && r.view !== 'following' ? `/${r.view}` : ''}${r.id ? `/${encodeURIComponent(r.id)}` : ''}`;
    case 'ask': return `#/ask${r.view === 'chat' ? `/chat${r.id ? `/${r.id}` : ''}` : ''}${r.q ? `?q=${encodeURIComponent(r.q)}` : ''}`;
    case 'tasks': return `#/tasks${r.list ? `/${r.list}` : ''}`;
    case 'task': return `#/task/${r.list}/${r.id}`;
    case 'habits': return `#/habits${r.day ? `?d=${r.day}` : ''}`;
    case 'habit': return `#/habit/${r.id}`;
    case 'habit-edit': return `#/habit-edit/${r.id}`;
    case 'folder': return `#/folder/${r.id}`;
    case 'tag': return `#/tag/${encodeURIComponent(r.tag)}`;
    case 'calendar': return `#/calendar${r.view && r.view !== 'month' ? `/${r.view}` : ''}${r.day ? `?d=${r.day}` : ''}`;
    default: return `#/${r.name}`;
  }
}

let depth = 0; // in-app pushes, so "back" never leaves the app
export const go = (r: Route, replace = false) => {
  const h = href(r);
  if (location.hash === h) return;
  if (replace) { history.replaceState(null, '', h); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else { depth++; location.hash = h; }
};
export const back = (fallback: Route) => {
  if (depth > 0) { depth--; history.back(); } else go(fallback, true);
};

const sub = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };
export function useRoute(): Route {
  const hash = useSyncExternalStore(sub, () => location.hash);
  return parse(hash);
}
