/** Admin: community reports from members and from the safety check. The server checks the owner on every call. */
import { useCallback, useEffect, useState } from 'react';
import { Ban, Check, Eye, EyeOff, Loader2, Trash2, UserCheck } from 'lucide-react';
import { ago } from '../lib/format';
import { toast } from '../lib/ui';
import { modAct, modReports, type Report } from '../lib/community';

export function ModGroup() {
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [list, setList] = useState<Report[] | null>(null);
  const load = useCallback(() => modReports(tab).then((r) => setList(r.reports), () => setList([])), [tab]);
  useEffect(() => { setList(null); void load(); }, [load]);
  const act = async (r: Report, action: 'hide' | 'unhide' | 'delete' | 'suspend' | 'unsuspend' | 'dismiss') => {
    const id = r.target === 'person' ? String(r.item?.handle ?? '') : String(r.item?.id ?? '');
    if (!id && action !== 'dismiss') { toast('It’s already gone'); }
    if (action === 'delete' && !confirm('Delete it for everyone?')) return;
    if (action === 'suspend' && !confirm(`Pause @${r.item?.handle} in the community? They can still use their journal.`)) return;
    try { await modAct({ report: r.id, target: r.target, id, action }); toast('Done'); await load(); } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
  };
  return (
    <div className="ios-group">
      <h3>Community reports</h3>
      <div className="seg cm-mod-seg" role="radiogroup" aria-label="Reports">
        <button role="radio" aria-checked={tab === 'open'} className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>To review</button>
        <button role="radio" aria-checked={tab === 'done'} className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Done</button>
      </div>
      <div className="ios-card">
        {list === null ? <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>
          : !list.length ? <p className="muted cm-pad">{tab === 'open' ? 'Nothing to review.' : 'No decisions yet.'}</p>
          : <ul className="cm-mod">
              {list.map((r) => {
                const it = r.item ?? {};
                const hidden = !!it.hidden;
                const paused = it.status === 'suspended';
                return (
                  <li key={r.id}>
                    <div className="cm-mod-head">
                      <b>{r.target === 'person' ? 'Profile' : r.target === 'comment' ? 'Comment' : 'Post'} by @{String(it.handle ?? '?')}</b>
                      <small className="muted">reported by {r.by === 'safety check' ? 'the safety check' : `@${r.by}`} · {ago(r.at)}</small>
                    </div>
                    {r.reason && <p className="cm-mod-reason">“{r.reason}”</p>}
                    {!r.item ? <p className="muted">Already deleted.</p>
                      : <blockquote className="cm-mod-item">{String(it.text ?? it.bio ?? it.name ?? '') || (r.target === 'post' ? '(photo, video or check-in)' : '')}</blockquote>}
                    {r.action && <p className="muted">Decision: {r.action}{r.decided ? ` · ${ago(r.decided)}` : ''}</p>}
                    {r.item && (
                      <div className="cm-mod-acts">
                        {r.target !== 'person' && (hidden
                          ? <button className="btn-ghost" onClick={() => void act(r, 'unhide')}><Eye aria-hidden /> Show again</button>
                          : <button className="btn-ghost" onClick={() => void act(r, 'hide')}><EyeOff aria-hidden /> Hide</button>)}
                        {r.target !== 'person' && <button className="btn-ghost danger" onClick={() => void act(r, 'delete')}><Trash2 aria-hidden /> Delete</button>}
                        {paused
                          ? <button className="btn-ghost" onClick={() => void act(r, 'unsuspend')}><UserCheck aria-hidden /> Unpause @{String(it.handle)}</button>
                          : <button className="btn-ghost danger" onClick={() => void act(r, 'suspend')}><Ban aria-hidden /> Pause @{String(it.handle)}</button>}
                        {tab === 'open' && <button className="btn-ghost" onClick={() => void act(r, 'dismiss')}><Check aria-hidden /> It’s fine</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>}
      </div>
      <p>The safety check (Llama Guard on Workers AI) hides posts and comments it finds unsafe until you decide.</p>
    </div>
  );
}
