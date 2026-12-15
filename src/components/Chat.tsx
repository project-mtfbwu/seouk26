/**
 * Ask → Chat: a conversation about your own journal (ChatGPT/Perplexity pattern:
 * streamed answer, numbered source chips). Numbers come from the device first;
 * the model gets those numbers and at most 8 entries. Conversations are saved as
 * encrypted synced rows (kind 'chat') and listed under Recent chats.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, MessageSquare, Plus, Sparkles, Square, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { getState, save } from '../lib/store';
import { useAi } from '../lib/ai';
import { semantic } from '../lib/vec';
import { localAnswer, pickEntries, storyEntries, SUGGESTIONS, type Snippet } from '../lib/ask';
import { factsText } from '../lib/insights';
import { parseYmd, today as todayYmd } from '../lib/calendar';
import { go } from '../lib/router';
import { newId, type Note } from '../lib/types';
import { habitFacts } from '../lib/habits';
import { habitData } from '../lib/habitStore';
import { useChats, type ChatRow, type SavedMsg } from '../lib/overviewStore';
import { relLabel, srcLabel } from '../lib/format';
import { toast } from '../lib/ui';

const HABIT_Q = /habit|practi[cs]e|meditat|speaking|routine|stack|streak|workout|exercise/i;
function habitLines(range: { from: string; to: string }, now: string) {
  const { habits, marksOf } = habitData();
  return habits.length ? habitFacts(habits, marksOf, range.from, range.to, now) : [];
}

type Msg = { role: 'user'; text: string } | { role: 'assistant'; local: string[]; text: string; sources: Snippet[]; state: 'thinking' | 'streaming' | 'done' | 'error' | 'local'; error?: string };

/** The live conversation survives switching to Overview mid-answer (cleared by New chat or a vault switch). */
let kept: { id?: string; msgs: Msg[] } = { msgs: [] };
if (typeof window !== 'undefined') window.addEventListener('sk:vault', () => { kept = { msgs: [] }; });

const toSaved = (m: Msg): SavedMsg => (m.role === 'user' ? m : { role: 'assistant', text: m.text, local: m.local, sources: m.sources, error: m.state === 'error' ? m.error : undefined });
const fromSaved = (m: SavedMsg): Msg => (m.role === 'user' ? m : { ...m, state: m.error ? 'error' : m.text ? 'done' : 'local' });

function persist(id: string, msgs: Msg[]) {
  const st = getState();
  const cur = st.extras.find((x) => x.id === id) as ChatRow | undefined;
  const first = msgs.find((m) => m.role === 'user')?.text ?? 'Chat';
  const row = cur ?? ({ id, kind: 'chat' as Note['kind'], title: first.slice(0, 80), body: '', tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: Date.now(), updatedAt: Date.now(), msgs: [] } as ChatRow);
  save({ ...row, msgs: msgs.filter((m) => m.role === 'user' || m.state !== 'thinking').map(toSaved) } as Note, { now: true });
}

export function ChatView({ id, q: initialQ }: { id?: string; q?: string }) {
  const ai = useAi();
  const chats = useChats();
  const row = id ? chats.find((c) => c.id === id) : undefined;
  const [msgs, setMsgsState] = useState<Msg[]>(() => (id && kept.id === id ? kept.msgs : row ? row.msgs.map(fromSaved) : []));
  const chatId = useRef<string | undefined>(id);
  const setMsgs = (fn: Msg[] | ((m: Msg[]) => Msg[])) => setMsgsState((m) => { const next = typeof fn === 'function' ? fn(m) : fn; kept = { id: chatId.current, msgs: next }; return next; });
  const [q, setQ] = useState('');
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = msgs.some((m) => m.role === 'assistant' && (m.state === 'thinking' || m.state === 'streaming'));
  // Follow the route: opening a recent chat or "New chat" swaps the conversation without remounting,
  // so an answer that is still streaming keeps writing into the right chat.
  useEffect(() => {
    if (id === chatId.current && (msgs.length || !row)) return;
    chatId.current = id;
    setMsgsState(id && kept.id === id ? kept.msgs : row ? row.msgs.map(fromSaved) : []);
  }, [id, row]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (msgs.length) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs]);
  // "Ask about this" from Overview arrives as ?q=
  const asked = useRef(false);
  useEffect(() => { if (initialQ && !asked.current) { asked.current = true; void ask(initialQ); } }, [initialQ]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchLast = (fn: (m: Extract<Msg, { role: 'assistant' }>) => Partial<Extract<Msg, { role: 'assistant' }>>) =>
    setMsgs((all) => { const c = all.slice(); const m = c[c.length - 1]; if (m?.role === 'assistant') c[c.length - 1] = { ...m, ...fn(m) }; return c; });

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setQ('');
    if (!chatId.current) { chatId.current = newId('n'); go({ name: 'ask', view: 'chat', id: chatId.current }, true); }
    const cid = chatId.current;
    const now = todayYmd();
    const all = getState().notes;
    const local = localAnswer(all, text, now);
    const hLines = habitLines(local.range, now);
    if (HABIT_Q.test(text) && hLines.length) local.lines = [...hLines.map((l) => l.replace(/^Habit /, '')), ...local.lines];
    const history = msgs.flatMap((m) => m.role === 'user' ? [{ role: 'user', content: m.text }] : m.text ? [{ role: 'assistant', content: m.text }] : []).slice(-4);
    let latest: Msg[] = [];
    setMsgs((m) => (latest = [...m, { role: 'user', text }, { role: 'assistant', local: local.lines, text: '', sources: [], state: ai.enabled ? 'thinking' : 'local' }]));
    if (!ai.enabled) { persist(cid, latest); return; }
    const ctl = new AbortController(); abort.current = ctl;
    try {
      const sem = local.intent === 'find' || local.intent === 'mood' || local.intent === 'summary'
        ? await semantic(text, 12).catch(() => []) : [];
      // "what did I do / how did I feel / how regular": the whole period in time order, like the Overview narrator;
      // a search-style question: the entries that match it best, from any time.
      const entries = local.intent === 'summary' || local.intent === 'regular' || (local.intent === 'mood' && /\b(today|yesterday|week|month|days?)\b/i.test(text))
        ? storyEntries(all, local.range, 14)
        : pickEntries(all, text, local.intent === 'find' && !/\b(today|yesterday|week|month|days?)\b/i.test(text) ? null : local.range, sem.filter((s) => s.score > 0.35).map((s) => s.id), 12);
      patchLast(() => ({ sources: entries }));
      await api.chat(getState().keys!, {
        question: text,
        today: parseYmd(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        facts: [factsText(all, local.range, now), ...hLines].join('\n'),
        entries: entries.map(({ n, date, text: t }) => ({ n, date, text: t })),
        history,
      }, (piece) => patchLast((m) => ({ text: m.text + piece, state: 'streaming' })), ctl.signal);
      patchLast(() => ({ state: 'done' }));
    } catch (e) {
      if ((e as Error).name === 'AbortError') patchLast(() => ({ state: 'done' }));
      else patchLast(() => ({ state: 'error', error: navigator.onLine ? (e as Error).message : 'You are offline. The numbers above are from this device.' }));
    } finally {
      abort.current = null;
      persist(cid, kept.id === cid ? kept.msgs : latest);
    }
  }

  const newChat = () => { abort.current?.abort(); kept = { msgs: [] }; chatId.current = undefined; setMsgsState([]); go({ name: 'ask', view: 'chat' }, true); };

  return (
    <>
      <div className="ask-scroll">
        {msgs.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-hello"><Sparkles aria-hidden /><h2>Ask me about your days</h2><p className="muted small">{ai.enabled ? "I've read your journal. Ask what you did, how you felt, or what's been on your mind." : <>Numbers come from this device. Turn on AI in <a href="#/settings">Settings</a> and I'll read your entries and answer like a friend who remembers.</>}</p></div>
            <div className="chat-sugg" role="list" aria-label="Suggestions">
              {SUGGESTIONS.map((s) => <button role="listitem" key={s} onClick={() => void ask(s)}>{s}</button>)}
            </div>
            {chats.length > 0 && (
              <section className="chat-recent" aria-labelledby="recent-h">
                <h3 id="recent-h">Recent chats</h3>
                <ul>
                  {chats.slice(0, 20).map((c) => (
                    <li key={c.id}>
                      <button className="chat-item" onClick={() => go({ name: 'ask', view: 'chat', id: c.id })}><MessageSquare aria-hidden /><span><b>{c.title || 'Chat'}</b><small>{relLabel(c.updatedAt)} · {c.msgs.filter((m) => m.role === 'user').length} question{c.msgs.filter((m) => m.role === 'user').length === 1 ? '' : 's'}</small></span></button>
                      <button className="icon-btn" aria-label={`Delete chat: ${c.title}`} onClick={() => { save({ ...c, trashed: true } as Note); toast('Chat deleted', { label: 'Undo', run: () => { const r = getState().extras.find((x) => x.id === c.id); if (r) save({ ...r, trashed: false }); } }); }}><Trash2 /></button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <>
            <div className="chat-top"><button className="text-btn" onClick={newChat}><Plus aria-hidden /> New chat</button></div>
            {msgs.map((m, i) => m.role === 'user' ? <div key={i} className="msg me"><p>{m.text}</p></div> : <Answer key={i} m={m} />)}
          </>
        )}
        <div ref={end} />
      </div>
      <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <div className="ask-input">
          <label className="sr-only" htmlFor="ask-q">Ask a question</label>
          <input id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={ai.enabled ? 'Ask me anything about your days…' : 'Ask (numbers only, AI is off)'} enterKeyHint="send" autoComplete="off" />
          {busy
            ? <button type="button" className="send" onClick={() => abort.current?.abort()} aria-label="Stop"><Square fill="currentColor" /></button>
            : <button className="send" disabled={!q.trim()} aria-label="Send"><ArrowUp /></button>}
        </div>
      </form>
    </>
  );
}

function Answer({ m }: { m: Extract<Msg, { role: 'assistant' }> }) {
  const byN = new Map(m.sources.map((s) => [s.n, s]));
  // only the entries the answer actually used (it reads up to 14)
  const usedN = new Set([...m.text.matchAll(/\[([\d,\s\-–]+)\]/g)].flatMap((x) => x[1].split(/,\s*/).flatMap((p) => {
    const r = /^(\d+)\s*[-–]\s*(\d+)$/.exec(p.trim());
    return r ? Array.from({ length: Math.max(0, Math.min(20, +r[2] - +r[1]) + 1) }, (_, i) => +r[1] + i) : [Number(p)];
  })));
  const cited = m.sources.filter((s) => usedN.has(s.n));
  // Same day for every source → show just the time, so pills fit several per row.
  const oneDay = new Set(cited.map((s) => srcLabel(s.date).split(' · ')[0])).size === 1 && cited.length > 1;
  return (
    <div className="msg bot">
      {m.state === 'local' || (m.state === 'error' && !m.text) ? (
        <>
          <div className="bot-head"><Sparkles /> <b>From this device</b></div>
          <ul className="local">{m.local.map((l, i) => <li key={i}>{l}</li>)}</ul>
          {m.state === 'local' && <p className="muted small">Turn on AI in <a href="#/settings">Settings</a> for answers that read your entries.</p>}
        </>
      ) : null}
      {m.state === 'thinking' && <p className="thinking"><Loader2 className="spin" /> Reading your entries…</p>}
      {m.text && <div className="bot-text" aria-live="polite">{render(m.text, byN)}{m.state === 'streaming' && <span className="caret" />}</div>}
      {m.state === 'error' && <p className="danger small">Couldn't get a written answer: {m.error}</p>}
      {cited.length > 0 && (m.state === 'done' || m.state === 'streaming') && (
        <div className="sources" aria-label="Sources">
          {oneDay && <span className="src-day">{srcLabel(cited[0].date).split(' · ')[0]}</span>}
          {cited.map((s) => <button key={s.n} className="src" onClick={() => go({ name: 'item', id: s.id })} title={`${srcLabel(s.date)} — ${s.text}`}><i>{s.n}</i>{oneDay ? srcLabel(s.date).split(' · ')[1] ?? srcLabel(s.date) : srcLabel(s.date)}</button>)}
        </div>
      )}
      {m.state === 'done' && m.text && m.local.length > 0 && (
        <details className="chat-nums">
          <summary>Numbers from this device</summary>
          <ul className="local">{m.local.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </details>
      )}
      {m.state !== 'local' && <p className="ai-note">Told from your entries by AI, which can be wrong. Tap a source to see the entry.</p>}
    </div>
  );
}

/** Minimal markdown: paragraphs, "- " bullets, **bold**, and [n] citations as chips. */
function render(text: string, byN: Map<number, Snippet>) {
  const inline = (s: string, k: string) => s.split(/(\*\*[^*]+\*\*|\[\d+(?:,\s*\d+)*\])/g).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <b key={k + i}>{part.slice(2, -2)}</b>;
    const c = /^\[(\d+(?:,\s*\d+)*)\]$/.exec(part);
    if (c) return <Cites key={k + i} ns={c[1].split(/,\s*/).map(Number)} byN={byN} />;
    return part;
  });
  // "[1-7]" / "[2–4]" → "[1, 2, …, 7]" so ranges become source chips too
  text = text.replace(/\[(\d+)\s*[-–]\s*(\d+)\]/g, (_m, a: string, b: string) => {
    const lo = Number(a), hi = Number(b);
    return hi > lo && hi - lo <= 20 ? `[${Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).join(', ')}]` : `[${a}]`;
  });
  text = text.replace(/\](\s*)\[(?=\d)/g, ', ').replace(/\[(\d+(?:,\s*\d+)*)\]/g, (_m, g: string) => `[${[...new Set(g.split(/,\s*/))].join(', ')}]`);
  const blocks = text.trim().split(/\n{2,}/);
  return blocks.map((b, bi) => {
    const lines = b.split('\n');
    if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) return <ul key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''), `${bi}.${li}.`)}</li>)}</ul>;
    return <p key={bi}>{lines.map((l, li) => <span key={li}>{li > 0 && <br />}{inline(l, `${bi}.${li}.`)}</span>)}</p>;
  });
}

/** Citations as one quiet chip: "1–4" opens the first; a single number opens that entry. */
function Cites({ ns, byN }: { ns: number[]; byN: Map<number, Snippet> }) {
  const valid = [...new Set(ns)].filter((n) => byN.has(n)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const parts: string[] = [];
  for (let i = 0; i < valid.length; i++) {
    let j = i; while (j + 1 < valid.length && valid[j + 1] === valid[j] + 1) j++;
    parts.push(j > i + 1 ? `${valid[i]}–${valid[j]}` : j === i + 1 ? `${valid[i]}, ${valid[j]}` : `${valid[i]}`);
    i = j;
  }
  // a quiet marker in the text; the full-size buttons to open each entry are in the Sources row below
  return <sup className="cite-n" aria-label={`source${valid.length > 1 ? 's' : ''} ${parts.join(', ')}`}>{parts.join(', ')}</sup>;
}

