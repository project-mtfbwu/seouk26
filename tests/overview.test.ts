import { describe, expect, it } from 'vitest';
import { checkCites, fingerprint, needsRefresh, parseOverview, periodLabel, periodRange, STALE_MS, type Digest } from '../src/lib/overview';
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
  const d: Digest = { period: 'week', from: r.from, to: r.to, fp: 'a', at: 1_000_000, headline: 'h', bullets: [], next: '', sources: [] };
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
