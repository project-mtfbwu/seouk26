/**
 * Habit editor, laid out like a Google Tasks task page: a big title, then plain
 * rows (icon · label · value) that each open one small sheet. Steps are a
 * checklist of rows; tap one to edit, move or delete it. Save sits in the
 * header and in a bar at the bottom.
 */
import { useState } from 'react';
import {
  Bell, CalendarDays, Check, ChevronRight, Clock, Link2, Mic, Minus, Plus, Repeat as RepeatIcon, Sparkles, Sprout, Timer, Trash2, Users } from 'lucide-react';
import { Header } from './Header';
import { Sheet } from './Tasks';
import { PushDevice } from './HabitReminder';
import { COLORS, DOW, ICONS, colorCss, stacksOn } from './Habits';
import { back, go } from '../lib/router';
import { useStore } from '../lib/store';
import { newId } from '../lib/types';
import { toast } from '../lib/ui';
import { minutesOf, repeatLabel, TEMPLATES, type Habit, type HabitStep, type Repeat, type StepType } from '../lib/habits';
import { createHabit, getHabit, habitToday, saveHabit } from '../lib/habitStore';
import { suggestSteps } from '../lib/habitAi';
import { useAi } from '../lib/ai';
import { usePushStatus } from '../lib/push';
import { fmtTime } from '../lib/tasks';

const KINDS: { id: StepType; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'check', label: 'Tick', icon: <Check />, hint: 'Just tick it off' },
  { id: 'timer', label: 'Timer', icon: <Timer />, hint: 'A countdown when you press Start' },
  { id: 'record', label: 'Record', icon: <Mic />, hint: 'Saves a voice note to your journal' },
];
const kindOf = (t: StepType) => KINDS.find((k) => k.id === t) ?? KINDS[0];
const BEFORE = [0, 5, 10, 15, 30, 60];

type SheetName = null | 'look' | 'repeat' | 'time' | 'after' | 'ai' | { step: number | 'new' };

export function HabitEditor({ id }: { id: string }) {
  const existing = id === 'new' ? undefined : getHabit(id);
  const allHabits = useStore((s) => s.habits);
  const [h, setH] = useState<Habit>(() => existing ?? ({
    id: '', kind: 'habit', title: '', icon: '✨', color: 'accent', time: '07:00', repeat: { kind: 'daily' }, start: habitToday(), steps: [],
    remind: { on: false, before: 0 }, createdAt: 0, updatedAt: 0,
  } as Habit));
  const [sheet, setSheet] = useState<SheetName>(null);
  const [dirty, setDirty] = useState(false);
  const set = (p: Partial<Habit>) => { setH((x) => ({ ...x, ...p })); setDirty(true); };
  const others = allHabits.filter((x) => x.id !== h.id && !x.trashed && !x.archived && !stacksOn(x, h.id, allHabits));
  const total = minutesOf(h);
  const afterName = h.after?.habitId ? allHabits.find((x) => x.id === h.after!.habitId) : undefined;
  const close = () => setSheet(null);

  function saveIt() {
    const clean = { ...h, title: h.title.trim() || 'New habit', steps: h.steps.filter((s) => s.title.trim()).map((s) => ({ ...s, title: s.title.trim(), min: Math.max(0, Math.round(s.min || 0)) })) };
    if (existing) { saveHabit(clean); toast('Habit saved'); back({ name: 'habit', id: h.id }); }
    else { const { id: _drop, createdAt: _c, updatedAt: _u, ...rest } = clean; const n = createHabit(rest); toast('Habit added'); go({ name: 'habit', id: n.id }, true); }
  }
  const leave = () => {
    if (dirty && !confirm('Discard your changes?')) return;
    back({ name: existing ? 'habit' : 'habits', id: h.id } as never);
  };

  const timeText = h.time ? fmtTime(h.time) : 'Anytime';
  const remindText = h.time && h.remind?.on ? (h.remind.before ? `reminder ${h.remind.before} min before` : 'reminder at the time') : '';

  return (
    <section className="view detail habit-edit he">
      <Header title={existing ? 'Edit habit' : 'New habit'} onBack={leave}
        right={<button className="tk-save" onClick={saveIt}>Save</button>} />

      <div className="he-body">
        {!existing && (
          <div className="he-templates" role="group" aria-label="Start from a template">
            {TEMPLATES.map((t) => (
              <button key={t.title} className="chip" onClick={() => set({ title: t.title, icon: t.icon, color: t.color, time: t.time, minimum: t.minimum, steps: t.steps.map(([title, min, type]) => ({ id: newId('s'), title, min, type: type ?? 'check' })) })}>{t.icon} {t.title}</button>
            ))}
          </div>
        )}

        <div className="he-head">
          <button className="he-icon" style={{ ['--hb' as string]: colorCss(h.color) }} onClick={() => setSheet('look')} aria-label={`Icon ${h.icon} and colour. Change`}>{h.icon}</button>
          <label className="sr-only" htmlFor="he-title">Habit name</label>
          <textarea id="he-title" className="tk-d-title" rows={1} value={h.title} placeholder="Habit name" autoFocus={!existing}
            onChange={(e) => set({ title: e.target.value.replace(/\n/g, '') })} />
        </div>

        <ul className="he-rows">
          <Row icon={<RepeatIcon />} label="Repeat" value={repeatText(h.repeat)} onClick={() => setSheet('repeat')} />
          <Row icon={<Clock />} label="Time" value={timeText} sub={remindText} onClick={() => setSheet('time')} badge={h.time && h.remind?.on ? <Bell aria-label="Reminder on" /> : undefined} />
          <Row icon={<Link2 />} label="After" value={afterName ? `${afterName.icon} ${afterName.title}` : h.after?.text || 'Nothing'} onClick={() => setSheet('after')} />
          <li>
            <label className="he-row">
              <span className="he-ico" aria-hidden><CalendarDays /></span>
              <span className="he-label">Starts</span>
              <input type="date" className="he-date" value={h.start} onChange={(e) => e.target.value && set({ start: e.target.value })} />
            </label>
          </li>
          <li>
            <label className="he-row">
              <span className="he-ico" aria-hidden><Users /></span>
              <span className="he-label">Share check-ins<small className="he-sub">{h.groupId ? 'Part of a group routine' : 'Posts “done” to the community'}</small></span>
              <input type="checkbox" role="switch" className="he-switch" checked={!!h.community || !!h.groupId} disabled={!!h.groupId} onChange={(e) => set({ community: e.target.checked })} />
            </label>
          </li>
        </ul>

        <section className="he-steps" aria-labelledby="he-steps-h">
          <div className="he-sec-h">
            <h2 id="he-steps-h">Steps{total > 0 && <small> · {total} min</small>}</h2>
            <button className="text-btn" onClick={() => setSheet('ai')}><Sparkles aria-hidden /> Suggest</button>
          </div>
          {h.steps.length > 0 && (
            <ol className="he-steplist">
              {h.steps.map((s, i) => (
                <li key={s.id}>
                  <button className="he-step" onClick={() => setSheet({ step: i })}>
                    <span className="he-step-ico" aria-hidden>{kindOf(s.type).icon}</span>
                    <span className="he-step-t">{s.title || 'Untitled step'}</span>
                    <span className="he-step-m">{s.min} min<span className="sr-only">, {kindOf(s.type).label}. Edit</span></span>
                    <ChevronRight aria-hidden className="he-chev" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <button className="he-add" onClick={() => setSheet({ step: 'new' })}><Plus aria-hidden /> Add step</button>
          {!h.steps.length && <p className="muted small he-help">Optional. Break it into small steps you can tick, time or record.</p>}
        </section>

        <section className="he-min">
          <label className="he-row tall">
            <span className="he-ico" aria-hidden><Sprout /></span>
            <span className="he-col">
              <span className="he-label">Minimum on a bad day</span>
              <input value={h.minimum ?? ''} onChange={(e) => set({ minimum: e.target.value || undefined })} placeholder="e.g. Record yourself for 1 minute" />
              <small className="muted">Still counts as done; counted as a bad day.</small>
            </span>
          </label>
        </section>
      </div>

      <div className="tk-d-bar he-bar">
        <button className="pill-btn" onClick={saveIt}>{existing ? 'Save habit' : 'Add habit'}</button>
      </div>

      {sheet === 'look' && <LookSheet h={h} set={set} onClose={close} />}
      {sheet === 'repeat' && <RepeatSheet value={h.repeat} onDone={(repeat) => { set({ repeat }); close(); }} onClose={close} />}
      {sheet === 'time' && <TimeSheet h={h} onDone={(p) => { set(p); close(); }} onClose={close} />}
      {sheet === 'after' && <AfterSheet h={h} others={others} onDone={(after) => { set({ after }); close(); }} onClose={close} />}
      {sheet === 'ai' && <AiSheet title={h.title} onDone={(steps) => { set({ steps }); close(); }} onClose={close} />}
      {sheet && typeof sheet === 'object' && (
        <StepSheet step={sheet.step === 'new' ? undefined : h.steps[sheet.step]} index={sheet.step} count={h.steps.length} onClose={close}
          onSave={(s) => { set({ steps: sheet.step === 'new' ? [...h.steps, s] : h.steps.map((x, j) => (j === sheet.step ? s : x)) }); close(); }}
          onMove={(d) => { const i = sheet.step as number; const st = h.steps.slice(); const [x] = st.splice(i, 1); st.splice(i + d, 0, x); set({ steps: st }); setSheet({ step: i + d }); }}
          onDelete={() => { const i = sheet.step as number; const removed = h.steps[i]; set({ steps: h.steps.filter((_, j) => j !== i) }); close(); toast('Step removed', { label: 'Undo', run: () => setH((x) => { const st = x.steps.slice(); st.splice(i, 0, removed); return { ...x, steps: st }; }) }); }} />
      )}
    </section>
  );
}

function repeatText(r: Repeat) {
  if (r.kind === 'weekdays') {
    if (r.days.length === 7) return 'Every day';
    if (r.days.join() === '1,2,3,4,5') return 'Weekdays';
    return r.days.map((d) => DOW[d]).join(', ') || 'No days';
  }
  return repeatLabel(r);
}

function Row({ icon, label, value, sub, onClick, badge }: { icon: React.ReactNode; label: string; value: string; sub?: string; onClick: () => void; badge?: React.ReactNode }) {
  return (
    <li>
      <button className="he-row" onClick={onClick}>
        <span className="he-ico" aria-hidden>{icon}</span>
        <span className="he-label">{label}</span>
        <span className="he-val">{value}{sub && <small>{sub}</small>}</span>
        {badge}
        <ChevronRight aria-hidden className="he-chev" />
      </button>
    </li>
  );
}

function SheetFoot({ onClose, onDone, done = 'Done', disabled }: { onClose: () => void; onDone: () => void; done?: string; disabled?: boolean }) {
  return (
    <div className="tk-sheet-foot"><span className="spacer" /><button className="text-btn" onClick={onClose}>Cancel</button><button className="pill-btn" disabled={disabled} onClick={onDone}>{done}</button></div>
  );
}

function LookSheet({ h, set, onClose }: { h: Habit; set: (p: Partial<Habit>) => void; onClose: () => void }) {
  return (
    <Sheet label="Icon and colour" onClose={onClose}>
      <h2 className="tk-sheet-h">Icon and colour</h2>
      <div className="hb-icons" role="radiogroup" aria-label="Icon">
        {ICONS.map((i) => <button key={i} role="radio" aria-checked={h.icon === i} className={h.icon === i ? 'on' : ''} onClick={() => set({ icon: i })} aria-label={`Icon ${i}`}>{i}</button>)}
      </div>
      <label className="tk-field"><span>Or type</span><input value={h.icon} onChange={(e) => set({ icon: [...e.target.value].slice(-2).join('') || '✨' })} aria-label="Any emoji" /></label>
      <div className="hb-colors" role="radiogroup" aria-label="Colour">
        {COLORS.map((c) => <button key={c.id} role="radio" aria-checked={h.color === c.id} aria-label={c.label} className={h.color === c.id ? 'on' : ''} style={{ ['--c' as string]: c.css }} onClick={() => set({ color: c.id })} />)}
      </div>
      <SheetFoot onClose={onClose} onDone={onClose} />
    </Sheet>
  );
}

function RepeatSheet({ value, onDone, onClose }: { value: Repeat; onDone: (r: Repeat) => void; onClose: () => void }) {
  const [r, setR] = useState<Repeat>(value);
  const opts: { k: Repeat['kind']; label: string; make: () => Repeat }[] = [
    { k: 'daily', label: 'Every day', make: () => ({ kind: 'daily' }) },
    { k: 'weekdays', label: 'On certain days', make: () => ({ kind: 'weekdays', days: [1, 2, 3, 4, 5] }) },
    { k: 'weekly', label: 'A number of times a week', make: () => ({ kind: 'weekly', times: 3 }) },
    { k: 'interval', label: 'Every few days', make: () => ({ kind: 'interval', every: 2 }) },
  ];
  const bad = r.kind === 'weekdays' && !r.days.length;
  return (
    <Sheet label="Repeat" onClose={onClose}>
      <h2 className="tk-sheet-h">Repeat</h2>
      <div role="radiogroup" aria-label="Repeat" className="he-radios">
        {opts.map((o) => (
          <button key={o.k} role="radio" aria-checked={r.kind === o.k} className={`he-radio ${r.kind === o.k ? 'on' : ''}`} onClick={() => r.kind !== o.k && setR(o.make())}>
            <span className="he-dot" aria-hidden />{o.label}
          </button>
        ))}
      </div>
      {r.kind === 'weekdays' && (
        <div className="he-dows" role="group" aria-label="Days">
          {DOW.map((d, i) => { const on = r.days.includes(i); return (
            <button key={d} aria-pressed={on} aria-label={d} className={on ? 'on' : ''} onClick={() => setR({ kind: 'weekdays', days: on ? r.days.filter((x) => x !== i) : [...r.days, i].sort() })}>{d[0]}</button>
          ); })}
        </div>
      )}
      {r.kind === 'weekly' && <Stepper label="times a week" value={r.times} min={1} max={7} onChange={(times) => setR({ kind: 'weekly', times })} />}
      {r.kind === 'interval' && <Stepper label="days between" value={r.every} min={2} max={30} onChange={(every) => setR({ kind: 'interval', every })} prefix="Every" />}
      {bad && <p className="small danger">Pick at least one day.</p>}
      <SheetFoot onClose={onClose} onDone={() => onDone(r)} disabled={bad} />
    </Sheet>
  );
}

function Stepper({ value, min, max, onChange, label, prefix }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string; prefix?: string }) {
  return (
    <div className="he-stepper" role="group" aria-label={label}>
      {prefix && <span>{prefix}</span>}
      <button className="icon-btn" aria-label="Fewer" disabled={value <= min} onClick={() => onChange(value - 1)}><Minus /></button>
      <output aria-live="polite">{value}</output>
      <button className="icon-btn" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}><Plus /></button>
      <span>{label}</span>
    </div>
  );
}

function TimeSheet({ h, onDone, onClose }: { h: Habit; onDone: (p: Partial<Habit>) => void; onClose: () => void }) {
  const [time, setTime] = useState<string | undefined>(h.time);
  const [remind, setRemind] = useState(h.remind ?? { on: false, before: 0 });
  const push = usePushStatus();
  return (
    <Sheet label="Time and reminder" onClose={onClose} className="tk-when">
      <h2 className="tk-sheet-h">Time and reminder</h2>
      <div role="radiogroup" aria-label="When" className="he-radios">
        <button role="radio" aria-checked={!time} className={`he-radio ${!time ? 'on' : ''}`} onClick={() => setTime(undefined)}><span className="he-dot" aria-hidden />Anytime during the day</button>
        <button role="radio" aria-checked={!!time} className={`he-radio ${time ? 'on' : ''}`} onClick={() => setTime(time ?? h.time ?? '07:00')}><span className="he-dot" aria-hidden />At a set time</button>
      </div>
      {time && (
        <>
          <label className="tk-field"><Clock aria-hidden /><span>Time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value || undefined)} /></label>
          <label className="tk-field"><Bell aria-hidden /><span>Remind</span>
            <select value={remind.on ? String(remind.before) : 'off'} onChange={(e) => setRemind(e.target.value === 'off' ? { ...remind, on: false } : { on: true, before: Number(e.target.value) })}>
              <option value="off">No reminder</option>
              {BEFORE.map((b) => <option key={b} value={b}>{b ? `${b} min before` : 'At the time'}</option>)}
            </select>
          </label>
          {remind.on && push !== 'on' && <PushDevice />}
        </>
      )}
      <SheetFoot onClose={onClose} onDone={() => onDone({ time, remind })} />
    </Sheet>
  );
}

function AfterSheet({ h, others, onDone, onClose }: { h: Habit; others: Habit[]; onDone: (a: Habit['after']) => void; onClose: () => void }) {
  const [v, setV] = useState(h.after?.habitId ? `h:${h.after.habitId}` : h.after?.text !== undefined ? 'text' : '');
  const [text, setText] = useState(h.after?.text ?? '');
  const pick = (x: string) => setV(x);
  return (
    <Sheet label="Do it after" onClose={onClose}>
      <h2 className="tk-sheet-h">Do it after</h2>
      <p className="muted small he-help">Stacking a habit on something you already do makes it easier to remember.</p>
      <div role="radiogroup" aria-label="After" className="he-radios">
        <button role="radio" aria-checked={v === ''} className={`he-radio ${v === '' ? 'on' : ''}`} onClick={() => pick('')}><span className="he-dot" aria-hidden />Nothing</button>
        {others.map((o) => (
          <button key={o.id} role="radio" aria-checked={v === `h:${o.id}`} className={`he-radio ${v === `h:${o.id}` ? 'on' : ''}`} onClick={() => pick(`h:${o.id}`)}><span className="he-dot" aria-hidden />{o.icon} {o.title}</button>
        ))}
        <button role="radio" aria-checked={v === 'text'} className={`he-radio ${v === 'text' ? 'on' : ''}`} onClick={() => pick('text')}><span className="he-dot" aria-hidden />Something else…</button>
      </div>
      {v === 'text' && (
        <label className="tk-field"><span>After</span><input data-autofocus value={text} placeholder="e.g. brushing my teeth" onChange={(e) => setText(e.target.value)} /></label>
      )}
      <SheetFoot onClose={onClose} disabled={v === 'text' && !text.trim()}
        onDone={() => onDone(v.startsWith('h:') ? { habitId: v.slice(2) } : v === 'text' ? { text: text.trim() } : undefined)} />
    </Sheet>
  );
}

function StepSheet({ step, index, count, onSave, onMove, onDelete, onClose }: {
  step?: HabitStep; index: number | 'new'; count: number; onSave: (s: HabitStep) => void; onMove: (d: number) => void; onDelete: () => void; onClose: () => void;
}) {
  const [s, setS] = useState<HabitStep>(step ?? { id: newId('s'), title: '', min: 5, type: 'timer' });
  const isNew = index === 'new';
  const ok = s.title.trim().length > 0;
  return (
    <Sheet label={isNew ? 'Add step' : 'Edit step'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ ...s, title: s.title.trim() }); }}>
        <h2 className="tk-sheet-h">{isNew ? 'Add step' : `Step ${(index as number) + 1}`}</h2>
        <label className="sr-only" htmlFor="he-step-t">Step headline</label>
        <textarea id="he-step-t" data-autofocus className="tk-add-title he-step-in" rows={1} value={s.title} placeholder="Step headline, e.g. Breathe slowly" enterKeyHint="done"
          onChange={(e) => setS({ ...s, title: e.target.value.replace(/\n/g, '') })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (ok) onSave({ ...s, title: s.title.trim() }); } }} />
        <Stepper label="minutes" value={s.min} min={0} max={240} onChange={(min) => setS({ ...s, min })} />
        <div role="radiogroup" aria-label="Kind of step" className="he-kinds">
          {KINDS.map((k) => (
            <button type="button" key={k.id} role="radio" aria-checked={s.type === k.id} className={s.type === k.id ? 'on' : ''} onClick={() => setS({ ...s, type: k.id })}>
              {k.icon}<b>{k.label}</b><small>{k.hint}</small>
            </button>
          ))}
        </div>
        {!isNew && (
          <div className="he-step-tools">
            <button type="button" className="text-btn" disabled={index === 0} onClick={() => onMove(-1)}>Move up</button>
            <button type="button" className="text-btn" disabled={index === count - 1} onClick={() => onMove(1)}>Move down</button>
            <span className="spacer" />
            <button type="button" className="icon-btn danger" aria-label="Delete step" onClick={onDelete}><Trash2 /></button>
          </div>
        )}
        <div className="tk-sheet-foot"><span className="spacer" /><button type="button" className="text-btn" onClick={onClose}>Cancel</button><button className="pill-btn" disabled={!ok}>{isNew ? 'Add' : 'Done'}</button></div>
      </form>
    </Sheet>
  );
}

function AiSheet({ title, onDone, onClose }: { title: string; onDone: (s: HabitStep[]) => void; onClose: () => void }) {
  const ai = useAi();
  const [mins, setMins] = useState(15);
  const [context, setContext] = useState('');
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const steps = await suggestSteps(title || 'New habit', mins, context);
      onDone(steps.map((x) => ({ id: newId('s'), title: x.title, min: x.min, type: x.type })));
      toast('Steps suggested · tap one to change it');
    } catch (e) { toast(`Couldn't suggest steps: ${(e as Error).message}`); }
    finally { setBusy(false); }
  }
  return (
    <Sheet label="Suggest steps" onClose={onClose}>
      <h2 className="tk-sheet-h"><Sparkles aria-hidden /> Suggest steps</h2>
      <p className="muted small he-help">Short headlines that add up to your total. You do the practice. This replaces the current steps.</p>
      <Stepper label="minutes in total" value={mins} min={2} max={180} onChange={setMins} />
      <label className="tk-field"><span>Focus</span><input value={context} placeholder="e.g. calm voice, business talk" onChange={(e) => setContext(e.target.value)} /></label>
      {!ai.enabled && <p className="small muted">Turn on AI in Settings → AI to use this. The templates work without AI.</p>}
      {!title.trim() && ai.enabled && <p className="small muted">Give the habit a name first.</p>}
      <SheetFoot onClose={onClose} onDone={() => void run()} done={busy ? 'Thinking…' : 'Suggest'} disabled={busy || !ai.enabled || !title.trim()} />
    </Sheet>
  );
}

