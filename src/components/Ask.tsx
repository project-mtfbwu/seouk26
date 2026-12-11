/**
 * Ask tab: two sub-tabs. Overview (a glance at your period, summary written by AI
 * in the background) and Chat (a separate conversation, saved and synced).
 */
import { go } from '../lib/router';
import type { Note } from '../lib/types';
import { Header } from './Header';
import { Overview } from './Overview';
import { ChatView } from './Chat';

type View = 'overview' | 'chat';
const TABS: { id: View; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'chat', label: 'Chat' }];

export function AskView({ notes, view = 'overview', id, q }: { notes: Note[]; view?: View; id?: string; q?: string }) {
  return (
    <section className={`view ${view === 'chat' ? 'ask' : ''}`}>
      <Header title="Ask" tabs={TABS} tab={view} onTab={(t) => go({ name: 'ask', view: t })} />
      {view === 'overview' ? <Overview notes={notes} /> : <ChatView id={id} q={q} />}
    </section>
  );
}
