/**
 * Tasks, after Google Tasks: lists as tabs with a Starred tab, an "Add a task"
 * sheet with an explicit Save, a date / time / repeat / notification sheet, a
 * task page with details and subtasks, a Completed section, sorting, and Undo
 * on every destructive step. Everything is stored inside the list's encrypted row.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft, ArrowUpDown, Bell, CalendarClock, Check, ChevronDown, CornerDownRight, List, MoreVertical, Plus, Repeat, Star, Sun, Trash2, X,
} from 'lucide-react';
import { Header } from './Header';
import { ShareLinkSheet } from './ShareLinkSheet';
import { readQuick } from '../lib/quickdate';
import { DictateButton } from './Dictate';
import { PushDevice } from './HabitReminder';
import { back, go } from '../lib/router';
import { createNote, getNote, save } from '../lib/store';
import { newId, type Note, type TaskItem } from '../lib/types';
import { addDays, parseYmd, today as todayYmd } from '../lib/calendar';
import {
  completeTask, dateGroup, dueLabel, dueToday, NOTIFY, orderTasks, REPEATS, repeatLabel, starred, subtasksOf, type SortMode, type TaskRepeat,
} from '../lib/tasks';
import { usePushStatus } from '../lib/push';
import { toast } from '../lib/ui';

const STARRED = 'starred';
const TODAY = 'today';
const LAST_LIST = 'sk:tasks-list';
const SORT = 'sk:tasks-sort';
const listName = (n: Note) => n.title.trim() || 'My Tasks';

// ---- store helpers ---------------------------------------------------------------------------
function updateTasks(listId: string, fn: (t: TaskItem[]) => TaskItem[]) {
  const l = getNote(listId);
  if (!l) return;
  save({ ...l, tasks: fn(l.tasks) });
}
function snapshot(listId: string) {
  const before = getNote(listId)?.tasks;
  return () => { const l = getNote(listId); if (l && before) save({ ...l, tasks: before }); };
}
function defaultList(lists: Note[]): string {
  const last = localStorage.getItem(LAST_LIST);
  if (last && lists.some((l) => l.id === last)) return last;
  if (lists[0]) return lists[0].id;
  return createNote('task', { title: 'My Tasks' }).id;
}
export function setDone(listId: string, id: string, done: boolean) {
  const undo = snapshot(listId);
  const l = getNote(listId);
  const t = l?.tasks.find((x) => x.id === id);
  if (!l || !t) return;
  if (done) {
    const { tasks, next } = completeTask(l.tasks, id, () => newId('t'));
    save({ ...l, tasks });
    toast(next ? `Completed · next one ${dueLabel(next, todayYmd())?.text ?? ''}` : '1 task completed', { label: 'Undo', run: undo });
  } else {
    updateTasks(listId, (ts) => ts.map((x) => (x.id === id ? { ...x, done: false, doneAt: undefined } : x)));
  }
}
function toggleStar(listId: string, id: string) {
  updateTasks(listId, (ts) => ts.map((x) => (x.id === id ? { ...x, starred: !x.starred } : x)));
}
function deleteTask(listId: string, id: string) {
  const undo = snapshot(listId);
  updateTasks(listId, (ts) => ts.filter((x) => x.id !== id && x.parentId !== id));
  toast('Task deleted', { label: 'Undo', run: undo });
}

// ---- sheet (bottom on phones, centred on desktop) ----------------------------------------------
/** A modal sheet: focus moves in, Tab stays in, Escape and the scrim close, focus returns. It rides above the phone keyboard. */
export function Sheet({ label, onClose, children, className = '' }: { label: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  const closeRef = useRef(onClose); closeRef.current = onClose; // Escape calls the latest onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    (box.querySelector<HTMLElement>('[data-autofocus]') ?? box.querySelector<HTMLElement>('input,textarea,select,button'))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab') {
        const f = [...box.querySelectorAll<HTMLElement>('button:not([disabled]),input,textarea,select,[href]')];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    const vv = window.visualViewport;
    const onVv = () => vv && setLift(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    document.addEventListener('keydown', key, true);
    vv?.addEventListener('resize', onVv); vv?.addEventListener('scroll', onVv);
    return () => { document.removeEventListener('keydown', key, true); vv?.removeEventListener('resize', onVv); vv?.removeEventListener('scroll', onVv); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="scrim tk-scrim" onClick={onClose}>
      <div ref={ref} className={`tsheet ${className}`} role="dialog" aria-modal="true" aria-label={label} style={{ marginBottom: lift }} onClick={(e) => e.stopPropagation()}>
        <div className="grabber" aria-hidden />
        {children}
      </div>
    </div>
  );
}

// ---- date / time / repeat / notification -------------------------------------------------------
export type When = Pick<TaskItem, 'due' | 'time' | 'repeat' | 'notify'>;
const nextMonday = (d: string) => { let n = addDays(d, 1); while (parseYmd(n).getDay() !== 1) n = addDays(n, 1); return n; };

export function WhenSheet({ value, onDone, onClose }: { value: When; onDone: (w: When) => void; onClose: () => void }) {
  const t = todayYmd();
  const [w, setW] = useState<When>(value);
  const push = usePushStatus();
  const quick = [{ d: t, l: 'Today' }, { d: addDays(t, 1), l: 'Tomorrow' }, { d: nextMonday(t), l: 'Next week' }];
  const setTime = (time: string | undefined) => setW((x) => ({ ...x, time, due: x.due ?? (time ? t : undefined), notify: time ? (x.notify ?? 0) : undefined }));
  return (
    <Sheet label="Date and time" onClose={onClose} className="tk-when">
      <h2 className="tk-sheet-h">Date and time</h2>
      <div className="tk-quick" role="group" aria-label="Quick dates">
        {quick.map((q) => (
          <button key={q.l} className={`chip ${w.due === q.d ? 'on' : ''}`} aria-pressed={w.due === q.d} onClick={() => setW((x) => ({ ...x, due: q.d }))}>{q.l}</button>
        ))}
      </div>
      <label className="tk-field"><CalendarClock aria-hidden /><span>Date</span>
        <input type="date" value={w.due ?? ''} onChange={(e) => setW((x) => ({ ...x, due: e.target.value || undefined, ...(e.target.value ? {} : { time: undefined, notify: undefined, repeat: undefined }) }))} />
      </label>
      <label className="tk-field"><Bell aria-hidden /><span>Time</span>
        <input type="time" value={w.time ?? ''} onChange={(e) => setTime(e.target.value || undefined)} />
        {w.time && <button className="icon-btn" onClick={() => setTime(undefined)} aria-label="Remove time"><X /></button>}
      </label>
      {w.time && (
        <label className="tk-field"><Bell aria-hidden /><span>Notify</span>
          <select value={w.notify == null ? 'none' : String(w.notify)} onChange={(e) => setW((x) => ({ ...x, notify: e.target.value === 'none' ? undefined : Number(e.target.value) }))}>
            {NOTIFY.map((n) => <option key={String(n.v)} value={n.v == null ? 'none' : n.v}>{n.label}</option>)}
          </select>
        </label>
      )}
      <label className="tk-field"><Repeat aria-hidden /><span>Repeat</span>
        <select value={w.repeat ?? ''} onChange={(e) => setW((x) => ({ ...x, repeat: (e.target.value || undefined) as TaskRepeat | undefined, due: x.due ?? t }))}>
          <option value="">Does not repeat</option>
          {REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </label>
      {w.time && w.notify != null && push !== 'on' && <PushDevice />}
      <div className="tk-sheet-foot">
        <button className="text-btn" onClick={() => onDone({})} disabled={!w.due}>Clear</button>
        <span className="spacer" />
        <button className="text-btn" onClick={onClose}>Cancel</button>
        <button className="pill-btn" onClick={() => onDone(w)}>Done</button>
      </div>
    </Sheet>
  );
}

function WhenChip({ w, onClear, from }: { w: When; onClear?: () => void; from?: string }) {
  const d = dueLabel(w, todayYmd());
  if (!d) return null;
  return (
    <span className={`tk-chip ${d.overdue ? 'overdue' : ''} ${from ? 'typed' : ''}`} title={from ? `Read from “${from}”` : undefined}>
      <CalendarClock aria-hidden />{d.text}{from && <span className="sr-only"> (read from “{from}”)</span>}{w.repeat && <Repeat aria-label={repeatLabel(w.repeat)} />}{w.notify != null && w.time && <Bell aria-label="Notification on" />}
      {onClear && <button type="button" className="tk-chip-x" onClick={onClear} aria-label={from ? `Don't use “${from}” as a date` : 'Remove date'}><X /></button>}
    </span>
  );
}

// ---- add a task ------------------------------------------------------------------------------
function AddTaskSheet({ lists, listId, star, forToday, onClose }: { lists: Note[]; listId: string; star: boolean; forToday?: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [details, setDetails] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [w, setW] = useState<When>({});
  const [isStar, setStar] = useState(star);
  const [when, setWhen] = useState(false);
  const [target, setTarget] = useState(listId);
  const [count, setCount] = useState(0);
  // dates typed in the text ("Call Sam tomorrow 5pm"), as in Microsoft To Do; the chip's × ignores them
  const [ignored, setIgnored] = useState('');
  const q = useMemo(() => text.trim() && !w.due ? readQuick(text, todayYmd()) : null, [text, w.due]);
  const typed = q && ignored !== q.matched.join(' ') ? q : null;
  const [noToday, setNoToday] = useState(false);
  const eff: When = w.due ? w : typed ? { due: typed.due, time: typed.time, repeat: typed.repeat, notify: typed.time ? 0 : undefined } : forToday && !noToday ? { due: todayYmd() } : {};
  const ok = text.trim().length > 0;
  const input = useRef<HTMLInputElement>(null);
  /** Enter saves and stays open for the next task (rapid entry); the Save button saves and closes */
  function saveIt(keepOpen = false) {
    if (!ok) return;
    const id = target || defaultList(lists);
    const title = (typed?.clean || text).trim();
    const t: TaskItem = { id: newId('t'), text: title, done: false, details: details.trim() || undefined, starred: isStar || undefined, ...eff };
    updateTasks(id, (ts) => [t, ...ts]);
    localStorage.setItem(LAST_LIST, id);
    navigator.vibrate?.(8);
    if (keepOpen) {
      setCount((n) => n + 1); setText(''); setDetails(''); setW({}); setIgnored('');
      input.current?.focus();
      return;
    }
    toast(count ? `${count + 1} tasks added` : star && !lists.length ? 'Task added to My Tasks' : 'Task added');
    onClose();
  }
  const close = () => { if (count) toast(`${count} task${count > 1 ? 's' : ''} added`); onClose(); };
  // several tasks said in one go: show them to tick before adding (step 4 of the fast-input track)
  const [spoken, setSpoken] = useState<{ text: string; on: boolean }[] | null>(null);
  function heard(r: { tasks?: string[] }) {
    const ts = (r.tasks ?? []).filter(Boolean);
    if (ts.length === 1) { setText(ts[0]); input.current?.focus(); }
    else if (ts.length > 1) setSpoken(ts.map((t) => ({ text: t, on: true })));
  }
  function addSpoken() {
    const pick = (spoken ?? []).filter((x) => x.on && x.text.trim());
    const id = target || defaultList(lists);
    const made: TaskItem[] = pick.map((x) => {
      const q = readQuick(x.text, todayYmd());
      return { id: newId('t'), text: (q?.clean || x.text).trim(), done: false, ...(q ? { due: q.due, time: q.time, repeat: q.repeat, notify: q.time ? 0 : undefined } : {}) };
    });
    if (made.length) { updateTasks(id, (ts) => [...made, ...ts]); localStorage.setItem(LAST_LIST, id); }
    toast(`${made.length + count} task${made.length + count === 1 ? '' : 's'} added`);
    onClose();
  }
  return (
    <>
      <Sheet label="Add a task" onClose={close} className="tk-add">
        {spoken ? (
          <div className="tk-spoken">
            <h2 className="tk-sheet-h">You said {spoken.length} tasks</h2>
            <ul>
              {spoken.map((x, i) => {
                const q = readQuick(x.text, todayYmd());
                const w2: When | null = q ? { due: q.due, time: q.time, repeat: q.repeat, notify: q.time ? 0 : undefined } : null;
                return (
                  <li key={i}>
                    <label className="tk-spoken-row">
                      <input type="checkbox" checked={x.on} onChange={(e) => setSpoken(spoken.map((y, k) => k === i ? { ...y, on: e.target.checked } : y))} />
                      <span><span className="tk-spoken-t">{(q?.clean || x.text)}</span>{w2?.due && <WhenChip w={w2} />}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="tk-add-bar">
              <button type="button" className="btn-ghost tk-back" onClick={() => setSpoken(null)}>Back</button>
              <span className="spacer" />
              <button type="button" className="tk-save" disabled={!spoken.some((x) => x.on)} onClick={addSpoken}>Add {spoken.filter((x) => x.on).length}</button>
            </div>
          </div>
        ) : (
        <form onSubmit={(e) => { e.preventDefault(); saveIt(); }}>
          <label className="sr-only" htmlFor="tk-new">New task</label>
          <input id="tk-new" ref={input} data-autofocus className="tk-add-title" value={text} placeholder="New task, e.g. Call Sam tomorrow 5pm" autoComplete="off" enterKeyHint="next"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); saveIt(true); } }} />
          {showDetails && (
            <><label className="sr-only" htmlFor="tk-new-d">Details</label>
              <textarea id="tk-new-d" className="tk-add-details" rows={2} value={details} placeholder="Add details" onChange={(e) => setDetails(e.target.value)} /></>
          )}
          {(eff.due || lists.length > 1) && (
            <div className="tk-add-meta">
              {eff.due && <WhenChip w={eff} from={w.due ? undefined : typed?.matched.join(' ')} onClear={() => { if (w.due) setW({}); else if (typed) setIgnored(typed.matched.join(' ')); else setNoToday(true); input.current?.focus(); }} />}
              {lists.length > 1 && (
                <label className="tk-add-list"><List aria-hidden /><span className="sr-only">List</span>
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{listName(l)}</option>)}</select>
                </label>
              )}
            </div>
          )}
          <div className="tk-add-bar">
            <button type="button" className={`icon-btn ${showDetails ? 'on' : ''}`} aria-pressed={showDetails} aria-label="Add details" onClick={() => setShowDetails((v) => !v)}><AlignLeft /></button>
            <button type="button" className={`icon-btn ${w.due ? 'on' : ''}`} aria-label="Add date and time" onClick={() => { if (!w.due && typed) { setW(eff); setText(typed.clean); } setWhen(true); }}><CalendarClock /></button>
            <button type="button" className={`icon-btn ${isStar ? 'starred' : ''}`} aria-pressed={isStar} aria-label="Star" onClick={() => setStar((v) => !v)}><Star fill={isStar ? 'currentColor' : 'none'} /></button>
            <DictateButton mode="tasks" className="icon-btn" onResult={heard} />
            <span className="spacer" />
            <span className="tk-added" role="status">{count > 0 ? `${count} added` : ''}</span>
            {count > 0 && !ok ? <button type="button" className="tk-save" onClick={close}>Done</button>
              : <button type="submit" className="tk-save" disabled={!ok}>Save</button>}
          </div>
        </form>
        )}
      </Sheet>
      {when && <WhenSheet value={w} onClose={() => setWhen(false)} onDone={(v) => { setW(v); setWhen(false); }} />}
    </>
  );
}

// ---- one row ---------------------------------------------------------------------------------
const TaskRow = memo(function TaskRow({ t, listId, subs, listLabel }: { t: TaskItem; listId: string; subs?: TaskItem[]; listLabel?: string }) {
  const [leaving, setLeaving] = useState(false);
  const subDone = subs?.filter((s) => s.done).length ?? 0;
  const done = t.done || leaving;
  const tick = () => {
    if (t.done) { setDone(listId, t.id, false); return; }
    setLeaving(true);
    setTimeout(() => setDone(listId, t.id, true), 380); // let the tick land before the row moves
  };
  return (
    <li className={`tk-row ${done ? 'done' : ''} ${t.parentId ? 'sub' : ''} ${leaving ? 'leaving' : ''}`}>
      <button className="tk-check" role="checkbox" aria-checked={done} aria-label={t.text || 'Untitled task'} onClick={tick}><Check /></button>
      <button className="tk-main" onClick={() => go({ name: 'task', list: listId, id: t.id })}>
        <span className="tk-title">{t.text || 'Untitled task'}</span>
        {t.details && <span className="tk-details">{t.details.split('\n')[0]}</span>}
        {(t.due || listLabel || (subs && subs.length > 0)) && (
          <span className="tk-meta">
            {t.due && !t.done && <WhenChip w={t} />}
            {subs && subs.length > 0 && <span className="tk-subcount"><CornerDownRight aria-hidden />{subDone}/{subs.length}<span className="sr-only"> subtasks done</span></span>}
            {listLabel && <span className="tk-listname">{listLabel}</span>}
          </span>
        )}
      </button>
      {!t.parentId && !t.done && (
        <button className={`tk-star ${t.starred ? 'on' : ''}`} aria-pressed={!!t.starred} aria-label="Star" onClick={() => toggleStar(listId, t.id)}>
          <Star fill={t.starred ? 'currentColor' : 'none'} />
        </button>
      )}
    </li>
  );
});

// ---- small sheets ----------------------------------------------------------------------------
function NameSheet({ title, initial, onSave, onClose }: { title: string; initial: string; onSave: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <Sheet label={title} onClose={onClose}>
      <form className="tk-name" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onSave(v.trim()); onClose(); } }}>
        <h2 className="tk-sheet-h">{title}</h2>
        <label className="sr-only" htmlFor="tk-name">List name</label>
        <input id="tk-name" data-autofocus value={v} placeholder="Enter list title" onChange={(e) => setV(e.target.value)} />
        <div className="tk-sheet-foot"><span className="spacer" /><button type="button" className="text-btn" onClick={onClose}>Cancel</button><button className="pill-btn" disabled={!v.trim()}>Save</button></div>
      </form>
    </Sheet>
  );
}

function Menu({ label, icon, items }: { label: string; icon: React.ReactNode; items: { label: string; run: () => void; on?: boolean; danger?: boolean; disabled?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role=menuitem],[role=menuitemradio]')?.focus();
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); (ref.current?.firstElementChild as HTMLElement)?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const f = [...(ref.current?.querySelectorAll<HTMLElement>('[role^=menuitem]:not([disabled])') ?? [])];
        const i = f.indexOf(document.activeElement as HTMLElement);
        f[(i + (e.key === 'ArrowDown' ? 1 : -1) + f.length) % f.length]?.focus();
      }
    };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key, true); };
  }, [open]);
  const radio = items.some((i) => i.on != null);
  return (
    <div className="tk-menu-wrap" ref={ref}>
      <button className="icon-btn tk-hbtn" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((v) => !v)}>{icon}</button>
      {open && (
        <div className="menu tk-menu" role="menu" aria-label={label}>
          {items.map((i) => (
            <button key={i.label} role={radio ? 'menuitemradio' : 'menuitem'} aria-checked={radio ? !!i.on : undefined} disabled={i.disabled}
              className={`${i.danger ? 'danger' : ''} ${i.on ? 'on' : ''}`} onClick={() => { setOpen(false); i.run(); }}>
              {radio && <Check className={i.on ? '' : 'invisible'} aria-hidden />}{i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- the tab ---------------------------------------------------------------------------------
export function TasksView({ notes, list: listParam }: { notes: Note[]; list?: string }) {
  const lists = useMemo(() => notes.filter((n) => n.kind === 'task' && !n.trashed && !n.archived).sort((a, b) => a.createdAt - b.createdAt), [notes]);
  const [adding, setAdding] = useState(() => { const v = sessionStorage.getItem('sk:tasks-add'); sessionStorage.removeItem('sk:tasks-add'); return !!v; });
  const [naming, setNaming] = useState<null | 'new' | 'rename'>(null);
  const [linkSheet, setLinkSheet] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [sort, setSortState] = useState<SortMode>(() => (localStorage.getItem(SORT) as SortMode) || 'order');
  const setSort = (s: SortMode) => { localStorage.setItem(SORT, s); setSortState(s); };
  const last = localStorage.getItem(LAST_LIST);
  const cur = listParam === STARRED ? STARRED : listParam === TODAY ? TODAY
    : listParam && lists.some((l) => l.id === listParam) ? listParam
    : last && lists.some((l) => l.id === last) ? last : lists[0]?.id ?? '';
  useEffect(() => { if (cur && cur !== STARRED && cur !== TODAY) localStorage.setItem(LAST_LIST, cur); }, [cur]);
  const list = lists.find((l) => l.id === cur);
  const today = todayYmd();
  const open = useMemo(() => (list ? orderTasks(list.tasks.filter((t) => !t.done), sort) : []), [list, sort]);
  const done = useMemo(() => (list ? list.tasks.filter((t) => t.done && !t.parentId).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)) : []), [list]);
  const stars = useMemo(() => (cur === STARRED ? starred(lists) : []), [cur, lists]);
  const due = useMemo(() => (cur === TODAY ? dueToday(lists, today) : null), [cur, lists, today]);
  const openSubs = (id: string) => list!.tasks.filter((t) => t.parentId === id);
  const pick = (id: string) => go({ name: 'tasks', list: id }, true);

  const groups = useMemo(() => {
    if (sort !== 'date') return [{ name: '', items: open }];
    const m = new Map<string, TaskItem[]>();
    for (const t of open) { const g = dateGroup(t, today); m.set(g, [...(m.get(g) ?? []), t]); }
    return [...m].map(([name, items]) => ({ name, items }));
  }, [open, sort, today]);

  const total = lists.reduce((a, l) => a + l.tasks.filter((t) => !t.done && !t.parentId).length, 0);
  return (
    <section className="view tasks-v">
      <Header title="Tasks" sub={`${total} open`}
        right={<>
          <Menu label="Sort by" icon={<ArrowUpDown />} items={[
            { label: 'My order', on: sort === 'order', run: () => setSort('order') },
            { label: 'Date', on: sort === 'date', run: () => setSort('date') },
            { label: 'Starred recently', on: sort === 'starred', run: () => setSort('starred') },
          ]} />
          <Menu label="List options" icon={<MoreVertical />} items={[
            { label: 'Rename list', disabled: !list, run: () => setNaming('rename') },
            { label: 'Share list as link…', disabled: !list, run: () => setLinkSheet(true) },
            { label: `Delete all completed tasks${done.length ? ` (${done.length})` : ''}`, disabled: !done.length, run: () => {
              const undo = snapshot(list!.id); updateTasks(list!.id, (ts) => ts.filter((t) => !t.done && !(t.parentId && ts.find((p) => p.id === t.parentId)?.done)));
              toast(`${done.length} completed deleted`, { label: 'Undo', run: undo });
            } },
            { label: 'Delete list', danger: true, disabled: !list, run: () => {
              const l = list!; save({ ...l, trashed: true }); pick(lists.find((x) => x.id !== l.id)?.id ?? '');
              toast(`“${listName(l)}” deleted`, { label: 'Undo', run: () => { const n = getNote(l.id); if (n) save({ ...n, trashed: false }); pick(l.id); } });
            } },
          ]} />
        </>} />
      <div className="tk-tabbar">
      <div className="tk-tabs" role="tablist" aria-label="Task lists">
        <button role="tab" aria-selected={cur === STARRED} className={`tk-tab star ${cur === STARRED ? 'on' : ''}`} onClick={() => pick(STARRED)} aria-label="Starred"><Star fill={cur === STARRED ? 'currentColor' : 'none'} /></button>
        <button role="tab" aria-selected={cur === TODAY} className={`tk-tab ${cur === TODAY ? 'on' : ''}`} onClick={() => pick(TODAY)}><Sun aria-hidden className="tk-tab-ico" /> Today</button>
        {lists.map((l) => (
          <button key={l.id} role="tab" aria-selected={cur === l.id} className={`tk-tab ${cur === l.id ? 'on' : ''}`} onClick={() => pick(l.id)}>{listName(l)}</button>
        ))}
      </div>
        <button className="tk-tab new" onClick={() => setNaming('new')}><Plus aria-hidden /> New list</button>
      </div>

      <div className="tk-body" role="tabpanel" aria-label={cur === STARRED ? 'Starred' : cur === TODAY ? 'Today' : list ? listName(list) : 'Tasks'}>
        <button className="tk-addrow" onClick={() => setAdding(true)}><span className="tk-addico"><Plus /></span>Add a task</button>

        {cur === TODAY && due ? (
          due.overdue.length + due.today.length ? <>
            {due.overdue.length > 0 && <><h3 className="tk-group overdue">Overdue</h3><ul className="tk-list">{due.overdue.map(({ t, list: l }) => <TaskRow key={t.id} t={t} listId={l.id} listLabel={listName(l)} subs={subtasksOf(l.tasks, t.id)} />)}</ul></>}
            {due.today.length > 0 && <><h3 className="tk-group">Today</h3><ul className="tk-list">{due.today.map(({ t, list: l }) => <TaskRow key={t.id} t={t} listId={l.id} listLabel={listName(l)} subs={subtasksOf(l.tasks, t.id)} />)}</ul></>}
          </> : <Empty icon={<Sun />} title="Nothing due today" text="Tasks you add here, or give today's date, show up here." />
        ) : cur === STARRED ? (
          stars.length ? <ul className="tk-list">{stars.map(({ t, list: l }) => <TaskRow key={t.id} t={t} listId={l.id} listLabel={listName(l)} subs={subtasksOf(l.tasks, t.id)} />)}</ul>
            : <Empty icon={<Star />} title="No starred tasks" text="Star important tasks to see them here." />
        ) : !lists.length ? (
          <Empty icon={<Check />} title="No tasks yet" text="Add your to-dos and keep track of them here." />
        ) : (
          <>
            {open.length === 0 && <Empty icon={<Check />} title={done.length ? 'All tasks complete' : 'No tasks yet'} text={done.length ? 'Nice work!' : 'Add your to-dos and keep track of them here.'} />}
            {groups.map((g) => (
              <div key={g.name || 'all'}>
                {g.name && <h2 className={`tk-group ${g.name === 'Past' ? 'overdue' : ''}`}>{g.name}</h2>}
                <ul className="tk-list">
                  {g.items.flatMap((t) => {
                    const subs = openSubs(t.id);
                    return [<TaskRow key={t.id} t={t} listId={cur} subs={list!.tasks.filter((s) => s.parentId === t.id)} />,
                      ...subs.filter((s) => !s.done).map((s) => <TaskRow key={s.id} t={s} listId={cur} />)];
                  })}
                </ul>
              </div>
            ))}
            {done.length > 0 && (
              <div className="tk-done">
                <button className="tk-done-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                  Completed ({done.length}) <ChevronDown className={showDone ? 'up' : ''} aria-hidden />
                </button>
                {showDone && <ul className="tk-list">{done.map((t) => <TaskRow key={t.id} t={t} listId={cur} />)}</ul>}
              </div>
            )}
          </>
        )}
      </div>

      <button className="tk-fab" onClick={() => setAdding(true)} aria-label="Add a task"><Plus /></button>
      {adding && <AddTaskSheet lists={lists} listId={cur === STARRED || cur === TODAY ? (lists[0]?.id ?? '') : cur} star={cur === STARRED} forToday={cur === TODAY} onClose={() => setAdding(false)} />}
      {linkSheet && list && <ShareLinkSheet note={list} onClose={() => setLinkSheet(false)} />}
      {naming && (
        <NameSheet title={naming === 'new' ? 'Create new list' : 'Rename list'} initial={naming === 'rename' && list ? listName(list) : ''}
          onClose={() => setNaming(null)}
          onSave={(v) => {
            if (naming === 'rename' && list) { save({ ...list, title: v }); toast('List renamed'); }
            else { const n = createNote('task', { title: v }); pick(n.id); toast(`“${v}” created`); }
          }} />
      )}
    </section>
  );
}

function Empty({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="tk-empty"><span aria-hidden>{icon}</span><b>{title}</b><p>{text}</p></div>;
}

// ---- the task page ---------------------------------------------------------------------------
export function TaskDetail({ notes, listId, id }: { notes: Note[]; listId: string; id: string }) {
  const list = notes.find((n) => n.id === listId);
  const t = list?.tasks.find((x) => x.id === id);
  const lists = notes.filter((n) => n.kind === 'task' && !n.trashed && !n.archived).sort((a, b) => a.createdAt - b.createdAt);
  const [title, setTitle] = useState(t?.text ?? '');
  const [details, setDetails] = useState(t?.details ?? '');
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [when, setWhen] = useState(false);
  const [sub, setSub] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<Partial<TaskItem>>({});

  const flush = () => {
    clearTimeout(timer.current);
    const p = pending.current; pending.current = {};
    if (!Object.keys(p).length) return;
    updateTasks(listId, (ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x)));
    setSaved('saved');
  };
  const edit = (p: Partial<TaskItem>) => { pending.current = { ...pending.current, ...p }; setSaved('saving'); clearTimeout(timer.current); timer.current = setTimeout(flush, 400); };
  const now = (p: Partial<TaskItem>) => { flush(); updateTasks(listId, (ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x))); setSaved('saved'); };
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!t && list) go({ name: 'tasks', list: listId }, true); }, [t, list, listId]);
  if (!list || !t) return null;

  const subs = subtasksOf(list.tasks, id);
  const close = () => { flush(); back({ name: 'tasks', list: listId }); };
  const move = (to: string) => {
    flush();
    const src = getNote(listId)!, moving = src.tasks.filter((x) => x.id === id || x.parentId === id);
    save({ ...src, tasks: src.tasks.filter((x) => !moving.includes(x)) });
    updateTasks(to, (ts) => [...moving, ...ts]);
    localStorage.setItem(LAST_LIST, to);
    toast(`Moved to ${listName(getNote(to)!)}`);
    go({ name: 'task', list: to, id }, true);
  };
  const addSub = () => {
    const v = sub.trim(); if (!v) return;
    flush();
    updateTasks(listId, (ts) => { const i = ts.findIndex((x) => x.id === id); const lastSub = ts.reduce((a, x, j) => (x.parentId === id ? j : a), i); const out = ts.slice(); out.splice(lastSub + 1, 0, { id: newId('t'), text: v, done: false, parentId: id }); return out; });
    setSub('');
  };

  return (
    <section className="view detail tk-detail">
      <Header title={listName(list)} onBack={close}
        right={<>
          <span className="tk-saved" aria-live="polite">{saved === 'saving' ? 'Saving…' : saved === 'saved' ? <><Check aria-hidden /> Saved</> : ''}</span>
          {!t.parentId && <button className={`icon-btn tk-hbtn ${t.starred ? 'starred' : ''}`} aria-pressed={!!t.starred} aria-label="Star" onClick={() => now({ starred: !t.starred })}><Star fill={t.starred ? 'currentColor' : 'none'} /></button>}
          <button className="icon-btn tk-hbtn" aria-label="Delete task" onClick={() => { flush(); deleteTask(listId, id); back({ name: 'tasks', list: listId }); }}><Trash2 /></button>
        </>} />
      <div className="tk-form">
        {t.parentId && <p className="muted small">Subtask of “{list.tasks.find((x) => x.id === t.parentId)?.text}”</p>}
        <label className="sr-only" htmlFor="tk-title">Title</label>
        <textarea id="tk-title" className={`tk-d-title ${t.done ? 'done' : ''}`} rows={1} value={title} placeholder="Enter title"
          onChange={(e) => { setTitle(e.target.value); edit({ text: e.target.value }); }} onBlur={flush} />
        <label className="tk-d-row"><AlignLeft aria-hidden /><span className="sr-only">Details</span>
          <textarea rows={2} value={details} placeholder="Add details" onChange={(e) => { setDetails(e.target.value); edit({ details: e.target.value || undefined }); }} onBlur={flush} />
        </label>
        <div className="tk-d-row">
          <CalendarClock aria-hidden />
          {(() => { const d = dueLabel(t, todayYmd()); return (
            <button className={`tk-when-btn ${d ? '' : 'empty'} ${d?.overdue ? 'overdue' : ''}`} onClick={() => setWhen(true)} aria-label={d ? `Date and time: ${d.text}${t.repeat ? `, ${repeatLabel(t.repeat)}` : ''}. Change` : undefined}>
              {d ? <>{d.text}{t.repeat && <Repeat aria-hidden />}{t.notify != null && t.time && <Bell aria-hidden />}</> : 'Add date/time'}
            </button>); })()}
          {t.due && <button className="icon-btn tk-hbtn" aria-label="Remove date" onClick={() => now({ due: undefined, time: undefined, notify: undefined, repeat: undefined })}><X /></button>}
        </div>
        {!t.parentId && lists.length > 1 && (
          <label className="tk-d-row"><List aria-hidden /><span className="sr-only">List</span>
            <select value={listId} onChange={(e) => move(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{listName(l)}</option>)}</select>
          </label>
        )}
        {!t.parentId && (
          <div className="tk-subs">
            <h2>Subtasks</h2>
            {subs.length > 0 && (
              <ul>
                {subs.map((s) => (
                  <li key={s.id} className={s.done ? 'done' : ''}>
                    <button className="tk-check" role="checkbox" aria-checked={s.done} aria-label={s.text} onClick={() => updateTasks(listId, (ts) => ts.map((x) => (x.id === s.id ? { ...x, done: !x.done, doneAt: x.done ? undefined : Date.now() } : x)))}><Check /></button>
                    <label className="sr-only" htmlFor={`st-${s.id}`}>Subtask</label>
                    <input id={`st-${s.id}`} defaultValue={s.text} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.text) updateTasks(listId, (ts) => ts.map((x) => (x.id === s.id ? { ...x, text: v } : x))); }} />
                    <button className="icon-btn" aria-label={`Delete subtask ${s.text}`} onClick={() => deleteTask(listId, s.id)}><X /></button>
                  </li>
                ))}
              </ul>
            )}
            <form className="tk-subadd" onSubmit={(e) => { e.preventDefault(); addSub(); }}>
              <CornerDownRight aria-hidden />
              <label className="sr-only" htmlFor="tk-subnew">Add subtask</label>
              <input id="tk-subnew" value={sub} placeholder="Add subtask" enterKeyHint="done" onChange={(e) => setSub(e.target.value)} />
              <button className="text-btn" disabled={!sub.trim()}>Add</button>
            </form>
          </div>
        )}
      </div>
      <div className="tk-d-bar">
        <button className="tk-complete" onClick={() => { flush(); setDone(listId, id, !t.done); if (!t.done) back({ name: 'tasks', list: listId }); }}>
          {t.done ? 'Mark uncompleted' : 'Mark completed'}
        </button>
      </div>
      {when && <WhenSheet value={t} onClose={() => setWhen(false)} onDone={(w) => { now({ due: w.due, time: w.time, repeat: w.repeat, notify: w.notify }); setWhen(false); toast(w.due ? `Due ${dueLabel(w, todayYmd())?.text}` : 'Date removed'); }} />}
    </section>
  );
}

