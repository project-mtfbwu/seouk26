import { describe, expect, it } from 'vitest';
import { checkCites, checkParagraph, DIGEST_V, fingerprint, needsRefresh, parseOverview, parseStory, periodLabel, periodRange, STALE_MS, type Digest } from '../src/lib/overview';
import { storyEntries } from '../src/lib/ask';
import type { Note } from '../src/lib/types';

const note = (p: Partial<Note>): Note => ({ id: 'x', kind: 'journal', title: '', body: '', tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: 0, updatedAt: 0, ...p });

describe('periodRange', () => {
  it('today is one day', () => expect(periodRange('today', '2026-12-11')).toMatchObject({ from: '2026-12-11', to: '2026-12-11' }));
  it('month runs to the last day, leap years included', () => {
    expect(periodRange('month', '2028-02-10')).toMatchObject({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('month', '2026-12-11')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('week is 7 days containing today', () => {
    const r = periodRange('week', '2026-12-11');
    expect(r.from <= '2026-12-11' && r.to >= '2026-12-11').toBe(true);
  });
});

describe('parseOverview', () => {
  it('reads the three sections', () => {
    const o = parseOverview('HEADLINE: A steady week\n- Meditated 5 days [1]\n* Spoke less [2]\nNEXT: Try 10 minutes tomorrow');
    expect(o).toEqual({ headline: 'A steady week', bullets: ['Meditated 5 days [1]', 'Spoke less [2]'], next: 'Try 10 minutes tomorrow' });
  });
  it('tolerates bold labels, numbering and a missing headline label', () => {
    const o = parseOverview('Quiet day so far\n1. One entry\n**NEXT:** **Write tonight**');
    expect(o.headline).toBe('Quiet day so far');
    expect(o.bullets).toEqual(['One entry']);
    expect(o.next).toBe('Write tonight');
  });
  it('keeps at most 5 bullets', () => expect(parseOverview(Array.from({ length: 8 }, (_, i) => `- b${i}`).join('\n')).bullets).toHaveLength(5));
});

describe('checkCites', () => {
  const entries = [{ n: 1, text: 'Morning meditation, breathing felt calm' }, { n: 2, text: 'Office meeting about budget' }];
  it('keeps a citation that shares a word', () => expect(checkCites('Meditation felt calm [1]', entries)).toBe('Meditation felt calm [1]'));
  it('drops a wrong citation', () => expect(checkCites('Meditation felt calm [2]', entries)).toBe('Meditation felt calm'));
  it('drops unknown numbers and keeps the good ones', () => expect(checkCites('Budget meeting at office [2, 9]', entries)).toBe('Budget meeting at office [2]'));
});

describe('needsRefresh', () => {
  const r = periodRange('week', '2026-12-11');
  const d: Digest = { period: 'week', from: r.from, to: r.to, fp: 'a', at: 1_000_000, headline: 'h', bullets: [], next: '', sources: [], v: DIGEST_V, paras: ['p'] };
  it('refreshes when there is none', () => expect(needsRefresh(undefined, 'a', r, 0)).toBe(true));
  it('does not refresh when nothing changed', () => expect(needsRefresh(d, 'a', r, d.at + 10 * STALE_MS)).toBe(false));
  it('waits 30 minutes after a change', () => {
    expect(needsRefresh(d, 'b', r, d.at + STALE_MS - 1)).toBe(false);
    expect(needsRefresh(d, 'b', r, d.at + STALE_MS)).toBe(true);
  });
  it('refreshes when the period moved on', () => expect(needsRefresh({ ...d, from: '2026-11-30' }, 'a', r, d.at)).toBe(true));
});

describe('fingerprint', () => {
  const r = periodRange('today', '2026-12-11');
  const t = new Date(2026, 11, 11, 9).getTime();
  it('changes when an item in the period changes', () => {
    const a = fingerprint([note({ createdAt: t, updatedAt: t })], [], r, '2026-12-11');
    const b = fingerprint([note({ createdAt: t, updatedAt: t + 1 })], [], r, '2026-12-11');
    expect(a).not.toBe(b);
  });
  it('ignores old and trashed items', () => {
    const a = fingerprint([], [], r, '2026-12-11');
    expect(fingerprint([note({ createdAt: 1, updatedAt: 1 }), note({ trashed: true, createdAt: t, updatedAt: t })], [], r, '2026-12-11')).toBe(a);
  });
  it('changes when a habit tick changes', () => expect(fingerprint([], [5], r, '2026-12-11')).not.toBe(fingerprint([], [6], r, '2026-12-11')));
});

describe('periodLabel', () => {
  it('month label', () => expect(periodLabel(periodRange('month', '2026-12-11'))).toBe('December 2026'));
});

describe('parseStory (narrator)', () => {
  const reply = `TITLE: calm morning to tired evening
STORY:
You started the day with meditation [1]. Later the call with Riya ran long [2].

The day ended with a walk with Amma [4].
THREAD: Small calm moments kept the day steady.
NEXT: Review the reel scripts before bed.`;
  it('reads title, paragraphs, thread and next', () => {
    const o = parseStory(reply);
    expect(o.title).toBe('Calm morning to tired evening');
    expect(o.paras).toEqual(['You started the day with meditation [1]. Later the call with Riya ran long [2].', 'The day ended with a walk with Amma [4].']);
    expect(o.thread).toBe('Small calm moments kept the day steady.');
    expect(o.next).toBe('Review the reel scripts before bed.');
  });
  it('accepts story text on the STORY line and markdown bold labels', () => {
    const o = parseStory('**TITLE:** A quiet day\n**STORY:** You wrote one line about coffee [1].\nNEXT: Rest.');
    expect(o.title).toBe('A quiet day');
    expect(o.paras).toEqual(['You wrote one line about coffee [1].']);
    expect(o.thread).toBe('');
  });
  it('old-style digests are refreshed into stories', () => {
    const r = periodRange('today', '2026-12-15');
    const old: Digest = { period: 'today', from: r.from, to: r.to, fp: 'a', at: 1, headline: 'h', bullets: ['b'], next: '', sources: [] };
    expect(needsRefresh(old, 'a', r, 2)).toBe(true);
  });
});

describe('checkParagraph', () => {
  const entries = [{ n: 1, text: 'Did meditation for 20 minutes' }, { n: 2, text: 'Client call with Riya went long' }];
  it('keeps a matching citation per sentence and drops a wrong one', () => {
    expect(checkParagraph('You did your meditation [1]. The call with Riya ran long [1].', entries)).toBe('You did your meditation [1]. The call with Riya ran long.');
  });
  it('keeps closing quotes after a citation', () => {
    expect(checkParagraph('You said the call with "Riya went long" [2].', entries)).toBe('You said the call with "Riya went long" [2].');
  });
});

describe('storyEntries', () => {
  const mk = (day: number, hour: number, body: string): Note => ({ id: `${day}-${hour}`, kind: 'journal', title: '', body, tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: new Date(2026, 11, day, hour).getTime(), updatedAt: 0 });
  const r = { from: '2026-12-07', to: '2026-12-13', label: 'this week' } as const;
  it('spans the whole week, oldest first, when there are more entries than fit', () => {
    const notes = [];
    for (let d = 7; d <= 13; d++) for (let h = 8; h < 12; h++) notes.push(mk(d, h, `day ${d} hour ${h} ` + 'x'.repeat(h)));
    const e = storyEntries(notes, r as never, 10);
    expect(e).toHaveLength(10);
    const days = new Set(e.map((x) => x.date.slice(0, 10)));
    expect(days.size).toBe(7);
    expect(e[0].text).toContain('day 7');
    expect(e.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('labels time and kind', () => {
    const [x] = storyEntries([mk(9, 7, 'Morning')], r as never);
    expect(x.date).toMatch(/^Wed 9 Dec, 07:00 · journal$/);
    expect(x.text).toBe('Morning');
  });
});
