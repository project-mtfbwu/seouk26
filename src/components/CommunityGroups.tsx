/**
 * Group routines: one habit many people do together. Joining copies it into your own HabitStack;
 * ticking it done posts a check-in to the group. The numbers are the group's, never a ranking.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Flame, Loader2, Plus, Timer, Users } from 'lucide-react';
import { go } from '../lib/router';
import { toast } from '../lib/ui';
import { newId } from '../lib/types';
import { createHabit, getHabit, habitToday, saveHabit } from '../lib/habitStore';
import { minutesOf, repeatLabel, type Habit, type Repeat } from '../lib/habits';
import { useStore } from '../lib/store';
import { createGroup, endGroup, groupPage, groups, joinGroup, useMe, type Group, type GroupPage } from '../lib/community';
import { Header } from './Header';
import { FeedList, PersonAvatar, refreshFeeds } from './Community';
import { colorCss } from './Habits';

const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00') + n * 864e5).toISOString().slice(0, 10);

/** Group numbers from the check-ins: who showed up today, days in a row most of you did, time together this week. */
export function groupStats(g: GroupPage, today: string) {
  const n = Math.max(1, g.members.length);
  const byDay = new Map<string, Set<string>>();
  for (const c of g.checkins) { let s = byDay.get(c.day); if (!s) byDay.set(c.day, (s = new Set())); s.add(c.handle); }
  const showed = byDay.get(today)?.size ?? 0;
  const need = Math.max(1, Math.ceil(n / 2));
  let d = (byDay.get(today)?.size ?? 0) >= need ? today : addDays(today, -1);
  let streak = 0;
  while ((byDay.get(d)?.size ?? 0) >= need && streak < 400) { streak++; d = addDays(d, -1); }
  const weekStart = addDays(today, -6);
  const minutes = g.checkins.filter((c) => c.day >= weekStart && c.day <= today).reduce((s, c) => s + (c.minutes || 0), 0);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  return { n, showed, need, streak, minutes, days, byDay };
}
const hm = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

export function GroupsView() {
  const [list, setList] = useState<Group[] | null>(null);
  useEffect(() => { void groups().then((r) => setList(r.groups), () => setList([])); }, []);
  return (
    <div className="cm-groups">
      <button className="cm-quick" onClick={() => go({ name: 'community', view: 'new-group' })}><span className="cm-plus" aria-hidden><Plus /></span><span>Start a group routine</span></button>
      {list === null ? <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>
        : !list.length ? <div className="empty"><Users aria-hidden /><h2>No group routines yet</h2><p>Start one from a habit: others join, it lands in their HabitStack, and you see who showed up each day.</p></div>
        : <ul className="cm-glist">
            {list.map((g) => (
              <li key={g.id}>
                <a href={`#/community/group/${g.id}`}>
                  <span className="cm-g-ico" style={{ ['--hb' as string]: colorCss(g.color) }} aria-hidden>{g.icon || '✨'}</span>
                  <span className="cm-person-text"><b>{g.title}</b><small>{g.members} {g.members === 1 ? 'member' : 'members'}{g.minutes ? ` · ${g.minutes} min` : ''} · by @{g.by}</small></span>
                  {g.joined && <span className="cm-badge on">Joined</span>}
                </a>
              </li>
            ))}
          </ul>}
    </div>
  );
}

export function NewGroup({ habitId }: { habitId?: string }) {
  const habits = useStore((s) => s.habits).filter((h) => !h.trashed && !h.archived && !h.groupId);
  const [pick, setPick] = useState<string>(habitId ?? '');
  const [busy, setBusy] = useState(false);
  const h = pick ? getHabit(pick) : undefined;
  const start = async () => {
    if (!h) return;
    setBusy(true);
    try {
      const r = await createGroup({ title: h.title, icon: h.icon, color: h.color, minutes: minutesOf(h), routine: { steps: h.steps.map((s) => ({ title: s.title, minutes: s.min, type: s.type })), repeat: h.repeat, time: h.time, minimum: h.minimum } });
      saveHabit({ ...h, groupId: r.id, community: true });
      toast('Group routine started. Share it so people can join.');
      refreshFeeds();
      go({ name: 'community', view: 'group', id: r.id }, true);
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy(false);
  };
  return (
    <section className="view community">
      <Header title="Start a group routine" onBack={() => history.back()} />
      <div className="cm-pad">
        <p className="muted">Pick one of your habits. Others can join it: they get a copy of its steps in their own HabitStack, and everyone’s check-ins show up in the group.</p>
        {!habits.length ? <div className="empty"><p>Make a habit in HabitStack first.</p><button className="pill-btn big" onClick={() => go({ name: 'habit-edit', id: 'new' })}>New habit</button></div>
          : <ul className="cm-glist cm-pick" role="radiogroup" aria-label="Your habits">
              {habits.map((x) => (
                <li key={x.id}>
                  <button role="radio" aria-checked={pick === x.id} className={pick === x.id ? 'on' : ''} onClick={() => setPick(x.id)}>
                    <span className="cm-g-ico" style={{ ['--hb' as string]: colorCss(x.color) }} aria-hidden>{x.icon}</span>
                    <span className="cm-person-text"><b>{x.title}</b><small>{repeatLabel(x.repeat)}{minutesOf(x) ? ` · ${minutesOf(x)} min` : ''} · {x.steps.length} steps</small></span>
                  </button>
                </li>
              ))}
            </ul>}
        {h && <p className="cm-note">Your check-ins for “{h.title}” will be shared with the community from now on.</p>}
        <button className="btn-primary cm-save" disabled={!h || busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Start group routine'}</button>
      </div>
    </section>
  );
}

export function GroupView({ id }: { id: string }) {
  const me = useMe();
  const [g, setG] = useState<GroupPage | null | 'gone'>(null);
  const [busy, setBusy] = useState(false);
  const allHabits = useStore((s) => s.habits);
  const mine = allHabits.find((h) => h.groupId === id && !h.trashed);
  const load = useCallback(() => groupPage(id).then(setG, () => setG('gone')), [id]);
  useEffect(() => { void load(); }, [load]);
  const today = habitToday();
  const st = useMemo(() => (g && g !== 'gone' ? groupStats(g, today) : null), [g, today]);
  if (g === null) return <section className="view community"><Header title="Group routine" onBack={() => history.back()} /><p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p></section>;
  if (g === 'gone' || !st) return <section className="view community"><Header title="Group routine" onBack={() => history.back()} /><div className="empty"><h2>Not found</h2></div></section>;
  const joined = g.members.some((m) => m.me);

  const join = async () => {
    setBusy(true);
    try {
      await joinGroup(id, true);
      if (!mine) {
        const r = g.group.routine;
        createHabit({
          title: g.group.title, icon: g.group.icon || '✨', color: g.group.color || 'accent', time: r.time, minimum: r.minimum,
          repeat: (r.repeat as Repeat | null) ?? { kind: 'daily' }, groupId: id, community: true,
          steps: (r.steps ?? []).map((s) => ({ id: newId('s'), title: s.title, min: s.minutes, type: s.type ?? 'check' })),
        } as Partial<Habit>);
      }
      toast('Joined. It’s in your HabitStack now.');
      await load(); refreshFeeds();
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy(false);
  };
  const leave = async () => {
    if (!confirm('Leave this group routine? Your habit stays in HabitStack, it just stops posting here.')) return;
    setBusy(true);
    try {
      await joinGroup(id, false);
      if (mine) saveHabit({ ...mine, groupId: undefined, community: false });
      await load();
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy(false);
  };
  const share = async () => {
    const url = `${location.origin}/#/community/group/${id}`;
    try { if (navigator.share) await navigator.share({ title: g.group.title, text: `Join my “${g.group.title}” routine on seouk26`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* cancelled */ }
  };

  return (
    <section className="view community">
      <Header title={g.group.title} sub={`Group routine · by @${g.group.by}`} onBack={() => history.length > 1 ? history.back() : go({ name: 'community', view: 'groups' })} />
      <div className="cm-ghead">
        <span className="cm-g-ico big" style={{ ['--hb' as string]: colorCss(g.group.color) }} aria-hidden>{g.group.icon || '✨'}</span>
        <div className="cm-gtoday" aria-live="polite">
          <b>{st.showed} of {st.n}</b> showed up today
        </div>
      </div>
      <div className="cm-stats">
        <div><b><Flame aria-hidden /> {st.streak}</b><small>{st.streak === 1 ? 'day' : 'days'} in a row most of you showed up</small></div>
        <div><b><Timer aria-hidden /> {hm(st.minutes)}</b><small>together this week</small></div>
        <div><b><Users aria-hidden /> {st.n}</b><small>{st.n === 1 ? 'member' : 'members'}</small></div>
      </div>

      <div className="cm-grid" role="table" aria-label="Who showed up, last 14 days">
        <div role="row" className="cm-grid-row head"><span role="columnheader" className="sr-only">Member</span>{st.days.map((d) => <span role="columnheader" key={d} title={d}>{new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</span>)}</div>
        {g.members.map((m) => (
          <div role="row" className="cm-grid-row" key={m.handle}>
            <a role="rowheader" href={`#/community/@${m.handle}`}><PersonAvatar p={m} size={24} /><span>{m.me ? 'You' : `@${m.handle}`}</span></a>
            {st.days.map((d) => { const on = st.byDay.get(d)?.has(m.handle); return <span role="cell" key={d} className={`cm-dotc${on ? ' on' : ''}${d === today ? ' today' : ''}`} aria-label={`${d}: ${on ? 'showed up' : 'no'}`} />; })}
          </div>
        ))}
      </div>

      {(g.group.routine.steps?.length ?? 0) > 0 && (
        <div className="ios-group cm-pad0">
          <h3>The routine</h3>
          <ol className="cm-steps">{g.group.routine.steps!.map((s, i) => <li key={i}><span>{s.title}</span>{s.minutes ? <small>{s.minutes} min</small> : null}</li>)}</ol>
          {g.group.routine.repeat ? <p>{repeatLabel(g.group.routine.repeat as Repeat)}{g.group.routine.time ? ` · ${g.group.routine.time}` : ''}</p> : null}
        </div>
      )}

      <div className="cm-gactions">
        {joined ? <>
          {mine && <button className="btn-ghost" onClick={() => go({ name: 'habit', id: mine.id })}>Open my habit</button>}
          <button className="btn-ghost" onClick={() => void share()}>Invite</button>
          {g.group.mine || me.owner ? <button className="btn-link danger" onClick={() => { if (confirm('End this group routine for everyone?')) void endGroup(id).then(() => go({ name: 'community', view: 'groups' }, true)); }}>End group</button>
            : <button className="btn-link danger" disabled={busy} onClick={() => void leave()}>Leave</button>}
        </> : <button className="btn-primary" disabled={busy || g.group.ended} onClick={() => void join()}>{busy ? 'Joining…' : 'Join this routine'}</button>}
      </div>
      {joined && !mine && <p className="cm-note cm-pad">This routine isn’t in your HabitStack on this journal. <button className="btn-link" onClick={() => void join()}>Add it</button></p>}

      <h2 className="cm-sub">Check-ins</h2>
      <FeedList scope={`group:${id}`} empty={<p className="muted cm-pad">No check-ins yet. Tick the habit done in HabitStack and it shows up here.</p>} />
    </section>
  );
}
