import { describe, expect, it } from 'vitest';
import { heatmap, report, streaks, todayPlan, weekRange, factsText } from '../src/lib/insights';
import { intentOf, parseRange, localAnswer, pickEntries } from '../src/lib/ask';
import { cutPoints, muLaw, split, wavMuLaw, SAMPLE_RATE } from '../src/lib/audio';
import type { Note } from '../src/lib/types';

// Week starts follow the locale; pin en-GB (Monday) like the user's.
Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-GB' }, configurable: true });

// Hand-counted fixture. "Today" is Friday 11 Dec 2026; weeks start Monday (first = 1).
const T = '2026-12-11';
const at = (ymd: string, h = 12) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d, h).getTime(); };
let i = 0;
const note = (p: Partial<Note>): Note => ({ id: `n${++i}`, kind: 'journal', title: '', body: 'x', tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: at(T), updatedAt: at(T), ...p });
const voice = (sec: number) => ({ blobId: 'b' + (++i), kind: 'audio' as const, mime: 'audio/webm', duration: sec, size: 1, createdAt: 0 });

const notes: Note[] = [
  note({ createdAt: at('2026-12-07'), body: 'Mon entry', mood: '🙂' }),                 // Mon, self mood 4
  note({ createdAt: at('2026-12-08'), body: 'Tue entry', ai: { hash: 'x', mood: 2, model: 'm', at: 0 } }), // Tue, AI mood 2
  note({ createdAt: at('2026-12-08', 20), body: '', attachments: [voice(90)] }),        // Tue, 1.5 min voice
  note({ createdAt: at('2026-12-10'), body: 'Thu entry #work', mood: '😄' }),          // Thu, mood 5
  note({ createdAt: at(T), body: 'Fri entry', attachments: [voice(30)] }),             // Fri (today), 0.5 min
  note({ createdAt: at('2026-12-06'), body: 'last Sunday' }),                          // previous week
  note({ createdAt: at('2026-12-05'), body: 'last Saturday' }),
  note({ createdAt: at('2026-12-01'), body: 'trashed', trashed: true }),
  note({ kind: 'task', title: 'Errands', body: '', createdAt: at('2026-12-01'), tasks: [
    { id: 't1', text: 'call dentist', done: false, due: T },
    { id: 't2', text: 'renew passport', done: false, due: '2026-12-09' },
    { id: 't3', text: 'buy gift', done: true, doneAt: at('2026-12-09'), due: '2026-12-09' },
    { id: 't4', text: 'old thing', done: true }, // ticked before doneAt existed
  ] }),
  note({ kind: 'note', title: 'Plan', body: 'p', date: T, createdAt: at('2026-12-02') }),
];

describe('insights (hand-counted)', () => {
  const wk = weekRange(T, 0, 1);
  it('week is Mon 7 – Sun 13 Dec', () => expect(wk).toMatchObject({ from: '2026-12-07', to: '2026-12-13' }));
  it('weekly report', () => {
    const r = report(notes, wk, T);
    expect(r.entries).toBe(5);
    expect(r.daysWritten).toEqual(['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-11']);
    expect(r.daysMissed).toEqual(['2026-12-09']);
    expect(r.daysSoFar).toBe(5);
    expect(r.voiceNotes).toBe(2);
    expect(r.voiceMinutes).toBe(2);
    expect(r.tasksDone.map((t) => t.text)).toEqual(['buy gift']);
    expect(r.tasksDue.map((t) => t.text).sort()).toEqual(['buy gift', 'call dentist', 'renew passport']);
    expect(r.notes).toBe(1);
    expect(r.topTags[0]).toEqual(['work', 1]);
  });
  it('mood: self first, AI second; averages per day', () => {
    const m = report(notes, wk, T).mood;
    expect(m.fromYou).toBe(2);
    expect(m.fromAi).toBe(1);
    expect(m.avg).toBeCloseTo((4 + 2 + 5) / 3);
    expect(m.low).toMatchObject({ day: '2026-12-08', score: 2 });
    expect(m.high).toMatchObject({ day: '2026-12-10', score: 5 });
  });
  it('streaks: Thu+Fri now, longest Sat→Tue = 4', () => {
    expect(streaks(notes, T)).toMatchObject({ current: 2, longest: 4, writtenToday: true, totalDays: 6 });
    expect(streaks(notes, '2026-12-12').current).toBe(2); // tomorrow, before writing: streak still alive
    expect(streaks(notes, '2026-12-13').current).toBe(0);
  });
  it('heatmap: 12 Monday columns ending this week, counts per day', () => {
    const g = heatmap(notes, 12, T, 1);
    expect(g).toHaveLength(12);
    expect(g[11][0].day).toBe('2026-12-07');
    expect(g[11].map((c) => c.count)).toEqual([1, 2, 0, 1, 1, 0, 0]);
    expect(g[11][5].future).toBe(true);
  });
  it('today plan', () => {
    const p = todayPlan(notes, T);
    expect(p.due.map(({ t }) => t.text)).toEqual(['call dentist']);
    expect(p.overdue.map(({ t }) => t.text)).toEqual(['renew passport']);
    expect(p.dated.map((n) => n.title)).toEqual(['Plan']);
    expect(p.written).toHaveLength(1);
  });
  it('FACTS text carries the exact numbers', () => {
    const f = factsText(notes, wk, T);
    expect(f).toContain('Journal entries: 5, written on 4 of 5 days so far; no entry on Wed 9 Dec');
    expect(f).toContain('Reminders ticked off in this period: 1 (buy gift)');
    expect(f).toContain('Journaling streak: 2 day(s) now, longest ever 4');
  });
});

describe('Ask: question reading', () => {
  it('time periods, incl. Hinglish words', () => {
    expect(parseRange('what did I do this week', T)).toMatchObject({ from: '2026-12-07', to: '2026-12-13' });
    expect(parseRange('aaj ka plan kya hai', T)).toMatchObject({ from: T, to: T });
    expect(parseRange('how was yesterday', T)).toMatchObject({ from: '2026-12-10' });
    expect(parseRange('last 3 days', T)).toMatchObject({ from: '2026-12-09', to: T });
    expect(parseRange('on tuesday', T)).toMatchObject({ from: '2026-12-08', to: '2026-12-08' });
    expect(parseRange('in november', T)).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(parseRange('anything about my sister', T)).toBeNull();
  });
  it('intents', () => {
    expect(intentOf('How regular was I?')).toBe('regular');
    expect(intentOf('what is my sentiment this week')).toBe('mood');
    expect(intentOf('what did I plan for today')).toBe('plan');
    expect(intentOf('what did I do this week')).toBe('summary');
    expect(intentOf('dentist')).toBe('find');
  });
  it('local answer for regularity', () => {
    const a = localAnswer(notes, 'how regular was I this week', T);
    expect(a.lines[0]).toBe('You wrote on 4 of 5 days in this week (5 entries).');
  });
  it('picks entries inside the period, oldest first, numbered', () => {
    const s = pickEntries(notes, 'what did I do this week', weekRange(T, 0, 1));
    expect(s.length).toBeGreaterThan(3);
    expect(s.map((x) => x.n)).toEqual(s.map((_, k) => k + 1));
    expect(s.some((x) => x.text.includes('last Sunday'))).toBe(false);
    expect(s.some((x) => x.text.includes('trashed'))).toBe(false);
  });
});

describe('audio pieces for Whisper', () => {
  it('µ-law matches G.711 reference points', () => {
    expect(muLaw(0)).toBe(0xff);
    expect(muLaw(1)).toBe(0x80);
    expect(muLaw(-1)).toBe(0x00);
  });
  it('WAV header: format 7, mono, 16 kHz, 8-bit', () => {
    const w = wavMuLaw(new Float32Array(100));
    const v = new DataView(w.buffer);
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
    expect(v.getUint16(20, true)).toBe(7);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(40, true)).toBe(100);
    expect(w.length).toBe(144);
  });
  it('cuts long audio near every 15 s at the quietest point, never splitting short audio', () => {
    const sec = 40, pcm = new Float32Array(sec * SAMPLE_RATE);
    for (let k = 0; k < pcm.length; k++) pcm[k] = Math.sin(k / 7) * 0.5;
    const quiet = 13.2 * SAMPLE_RATE; pcm.fill(0, quiet, quiet + 1600); // a pause at 13.2 s
    const cuts = cutPoints(pcm);
    expect(cuts[0]).toBe(0);
    expect(Math.abs(cuts[1] / SAMPLE_RATE - 13.25)).toBeLessThan(0.1);
    expect(cuts.at(-1)).toBe(pcm.length);
    const parts = split(pcm);
    expect(parts.reduce((s, p) => s + p.sec, 0)).toBeCloseTo(sec, 3);
    expect(parts.every((p) => p.sec <= 15.01)).toBe(true);
    expect(split(new Float32Array(16 * SAMPLE_RATE))).toHaveLength(1);
  });
});
