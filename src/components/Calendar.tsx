import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, FileText, ListChecks, Plus } from 'lucide-react';
import type { Note } from '../lib/types';
import { createNote, save } from '../lib/store';
import { go } from '../lib/router';
import {
  MOODS, addDays, addMonths, dayIndex, dayMood, monthGrid, monthOf, parseYmd, stampFor, today, upcoming, weekStart, yearMoods, type DayItem,
} from '../lib/calendar';
import { EntryCard } from './EntryCard';
import { counts, dayStatus, dueToday, type Habit, type MarksOf } from '../lib/habits';
import { toggleAll, useHabitData } from '../lib/habitStore';
import { Layers } from 'lucide-react';
import { STATUS_WORD, colorCss } from './Habits';

/** Habits due on a day and how many are done (only for today and the past). */
function habitDay(habits: Habit[], marksOf: (id: string) => MarksOf, day: string) {
  const due = habits.filter((h) => !h.archived && dueToday(h, marksOf(h.id), day));
  return { due, done: due.filter((h) => counts(dayStatus(h, marksOf(h.id)(day)))).length };
}
import { Header } from './Header';

type View = 'month' | 'upcoming' | 'year';
const TABS: { id: View; label: string }[] = [{ id: 'month', label: 'Month' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'year', label: 'Year' }];
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const dowFmt = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'narrow' });
const shortFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Today / Tomorrow / Yesterday, else "Sun, Dec 13" (Apple Reminders). */
export function shortDay(d: string) {
  const t = today();
  return d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : d === addDays(t, -1) ? 'Yesterday' : shortFmt.format(parseYmd(d));
}

export function dayTitle(d: string) {
  const t = today();
  return d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : d === addDays(t, -1) ? 'Yesterday' : dayFmt.format(parseYmd(d));
}

export function CalendarView({ notes, view = 'month', day }: { notes: Note[]; view?: View; day?: string }) {
  const idx = useMemo(() => dayIndex(notes), [notes]);
  return (
    <section className="view cal">
      <Header title="Calendar" tabs={TABS} tab={view} onTab={(v) => go({ name: 'calendar', view: v, day }, true)} />
      {view === 'month' && <MonthView idx={idx} selected={day ?? today()} />}
      {view === 'upcoming' && <UpcomingView notes={notes} />}
      {view === 'year' && <YearView notes={notes} />}
    </section>
  );
}

/** Google/Apple Calendar month: grid with mood + dots, the picked day's items underneath. */
function MonthView({ idx, selected }: { idx: Map<string, DayItem[]>; selected: string }) {
  const [month, setMonth] = useState(monthOf(selected));
  useEffect(() => setMonth(monthOf(selected)), [selected]);
  const first = useMemo(() => weekStart(), []);
  const grid = useMemo(() => monthGrid(month, first), [month, first]);
  const t = today();
  const pick = (d: string) => go({ name: 'calendar', view: 'month', day: d === t ? undefined : d }, true);
  const touch = useRef<number | null>(null);
  const items = idx.get(selected) ?? [];
  const { habits, marksOf } = useHabitData();
  const habitByDay = useMemo(() => {
    const m = new Map<string, { due: Habit[]; done: number }>();
    if (habits.length) for (const week of grid) for (const c of week) if (c.day <= t) m.set(c.day, habitDay(habits, marksOf, c.day));
    return m;
  }, [habits, marksOf, grid, t]);

  return (
    <>
      <div className="cal-bar">
        <h2>{monthFmt.format(parseYmd(month + '-01'))}</h2>
        <span className="spacer" />
        {(month !== monthOf(t) || selected !== t) && <button className="pill-btn ghost" onClick={() => pick(t)}>Today</button>}
        <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft /></button>
        <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight /></button>
      </div>
      <div className="cal-grid" role="grid" aria-label={monthFmt.format(parseYmd(month + '-01'))}
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { if (touch.current === null) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) setMonth(addMonths(month, dx < 0 ? 1 : -1)); }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
          if (step) { e.preventDefault(); const d = addDays(selected, step); pick(d); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-day="${d}"]`)?.focus()); }
        }}>
        <div className="cal-dow" role="row">
          {grid[0].map((c) => <span key={c.day} role="columnheader">{dowFmt.format(parseYmd(c.day))}</span>)}
        </div>
        {grid.map((week, w) => (
          <div className="cal-week" role="row" key={w}>
            {week.map((c) => {
              const its = idx.get(c.day);
              const mood = dayMood(its);
              const kinds = new Set(its?.map((i) => i.type));
              const hd = habitByDay.get(c.day);
              return (
                <button key={c.day} role="gridcell" data-day={c.day} tabIndex={c.day === selected ? 0 : -1}
                  className={`cal-day ${c.inMonth ? '' : 'out'} ${c.day === t ? 'today' : ''} ${c.day === selected ? 'sel' : ''}`}
                  aria-selected={c.day === selected} onClick={() => pick(c.day)}>
                  <span className="cal-num">{parseYmd(c.day).getDate()}</span>
                  <span className="sr-only">{`, ${dayTitle(c.day)}${its ? `, ${its.length} item${its.length > 1 ? 's' : ''}` : ''}${mood ? `, mood ${mood}` : ''}${hd?.due.length ? `, habits ${hd.done} of ${hd.due.length} done` : ''}`}</span>
                  {mood ? <span className="cal-mood" aria-hidden>{mood}</span> : <span className="cal-mood" aria-hidden />}
                  <span className="cal-dots" aria-hidden>
                    {(['journal', 'note', 'task', 'due'] as const).filter((k) => kinds.has(k)).map((k) => <i key={k} className={`dot-${k}`} />)}
                    {hd && hd.due.length > 0 && <i className={`dot-habit ${hd.done === hd.due.length ? 'all' : hd.done ? 'some' : ''}`} />}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <DayAgenda day={selected} items={items} habits={habitDay(habits, marksOf, selected).due} marksOf={marksOf} />
    </>
  );
}

function DayAgenda({ day, items, habits = [], marksOf }: { day: string; items: DayItem[]; habits?: Habit[]; marksOf?: (id: string) => MarksOf }) {
  const [adding, setAdding] = useState(false);
  const add = (kind: 'journal' | 'note' | 'task') => {
    setAdding(false);
    const n = kind === 'journal' ? createNote('journal', { createdAt: stampFor(day) }) : createNote(kind, { date: day });
    go({ name: 'item', id: n.id });
  };
  return (
    <div className="cal-agenda">
      <div className="cal-agenda-head">
        <h3>{dayTitle(day)}</h3>
        <span className="spacer" />
        <div className="menu-wrap">
          <button className="pill-btn" onClick={() => setAdding(!adding)} aria-expanded={adding}><Plus /> Add</button>
          {adding && (
            <div className="menu" role="menu">
              <button role="menuitem" onClick={() => add('journal')}><BookOpen /> Journal entry</button>
              <button role="menuitem" onClick={() => add('note')}><FileText /> Note</button>
              <button role="menuitem" onClick={() => add('task')}><ListChecks /> Task list</button>
            </div>
          )}
        </div>
      </div>
      {habits.length > 0 && marksOf && (
        <div className="cal-habits">
          <a className="cal-habits-head" href={`#/habits${day === today() ? '' : `?d=${day}`}`}><Layers /> Habits <small>{habits.filter((h) => counts(dayStatus(h, marksOf(h.id)(day)))).length}/{habits.length} done</small></a>
          {habits.map((h) => {
            const m = marksOf(h.id)(day);
            const st = dayStatus(h, m);
            const done = counts(st);
            return (
              <div key={h.id} className={`cal-habit ${done ? 'done' : ''}`} style={{ ['--hb' as string]: colorCss(h.color) }}>
                <button className="rm-check" role="checkbox" aria-checked={done} aria-label={`${h.title}: ${STATUS_WORD[st]}`} disabled={day > today()} onClick={() => toggleAll(h, day, !done, m)}><Check /></button>
                <span>{h.icon} {h.title}</span>
                <small>{h.time ?? 'Anytime'}{st === 'minimum' ? ' · minimum' : st === 'skipped' ? ' · skipped' : ''}</small>
              </div>
            );
          })}
        </div>
      )}
      <AgendaItems items={items} />
      {!items.length && !habits.length && <p className="cal-empty">Nothing on this day.</p>}
    </div>
  );
}

function AgendaItems({ items }: { items: DayItem[] }) {
  return (
    <>
      {items.map((it) => it.type === 'due'
        ? <DueRow key={it.note.id + it.task.id} it={it} />
        : <EntryCard key={it.note.id} n={it.note} compact onOpen={() => go({ name: 'item', id: it.note.id })} />)}
    </>
  );
}

/** Apple Reminders row: round check, text, the list it belongs to. */
function DueRow({ it, overdue }: { it: Extract<DayItem, { type: 'due' }>; overdue?: boolean }) {
  const { note, task } = it;
  const toggle = () => save({ ...note, tasks: note.tasks.map((x) => x.id === task.id ? { ...x, done: !x.done, doneAt: x.done ? undefined : Date.now() } : x) });
  return (
    <div className={`due-row ${task.done ? 'done' : ''}`}>
      <button className="rm-check" role="checkbox" aria-checked={task.done} aria-label={task.text} onClick={toggle}><Check /></button>
      <button className="due-text" onClick={() => go({ name: 'item', id: note.id })}>
        <span>{task.text || 'Reminder'}</span>
        <small>{note.title || 'Tasks'}{overdue && task.due ? ` · due ${shortDay(task.due)}` : ''}</small>
      </button>
    </div>
  );
}

/** Google Calendar's Schedule view. */
function UpcomingView({ notes }: { notes: Note[] }) {
  const { overdue, days } = useMemo(() => upcoming(notes), [notes]);
  return (
    <div className="feed-list">
      {overdue.length > 0 && <>
        <div className="day-sep overdue"><span>Overdue</span></div>
        {overdue.map((it) => it.type === 'due' && <DueRow key={it.note.id + it.task.id} it={it} overdue />)}
      </>}
      {days.map(([d, items]) => (
        <div key={d}>
          <div className="day-sep"><span>{dayTitle(d)}</span></div>
          <AgendaItems items={items} />
        </div>
      ))}
      {!overdue.length && !days.length && (
        <div className="empty"><CalendarDays /><h2>Nothing coming up</h2><p>Give a note or task list a date, or a reminder a due day, and it shows here.</p></div>
      )}
    </div>
  );
}

/** Daylio's year in pixels: one square per day, coloured by that day's mood. */
function YearView({ notes }: { notes: Note[] }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const grid = useMemo(() => yearMoods(notes, year), [notes, year]);
  const logged = grid.flat().filter((v) => v !== null && v >= 0).length;
  const t = today();
  return (
    <div className="year">
      <div className="cal-bar">
        <h2>{year}</h2>
        <span className="muted small">{logged} day{logged === 1 ? '' : 's'} with a mood</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => setYear(year - 1)} aria-label="Previous year"><ChevronLeft /></button>
        <button className="icon-btn" onClick={() => setYear(year + 1)} aria-label="Next year"><ChevronRight /></button>
      </div>
      <div className="year-grid" role="grid" aria-label={`Moods in ${year}`}>
        <span />
        {grid.map((_, m) => <span key={m} className="year-m">{shortMonth.format(new Date(year, m, 1))}</span>)}
        {Array.from({ length: 31 }, (_, d) => (
          <div key={d} className="year-row" role="row">
            <span className="year-d">{d % 5 === 0 || d === 30 ? d + 1 : ''}</span>
            {grid.map((col, m) => {
              const v = col[d];
              const day = `${year}-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
              if (v === null) return <span key={m} className="px none" />;
              return <button key={m} className={`px ${v >= 0 ? `m${v + 1}` : ''} ${day === t ? 'today' : ''}`} role="gridcell"
                aria-label={`${dayTitle(day)}${v >= 0 ? `, ${MOODS[v]}` : ''}`} onClick={() => go({ name: 'calendar', view: 'month', day })} />;
            })}
          </div>
        ))}
      </div>
      <div className="year-legend">{MOODS.map((m, i) => <span key={m}><i className={`px m${i + 1}`} />{m}</span>)}</div>
    </div>
  );
}
