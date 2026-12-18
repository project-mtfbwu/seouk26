import { useEffect, useState } from 'react';

type RecoveryCase = { id:string; email:string; status:string; created_at:number; expires_at:number; decided_at:number|null; decided_by:string|null; owner_mail:string; user_mail:string|null };
type RecoveryState = { cases:RecoveryCase[]; fresh:boolean; available?:boolean };
const status = (c:RecoveryCase) => c.status==='pending' && c.expires_at<=Date.now()?'expired':c.status;
async function call(path:string='', method='GET') {
  const r=await fetch('/api/recovery'+path,{method,headers:{'x-seouk26':'1'},cache:'no-store'});
  const j=await r.json();
  if(!r.ok) throw new Error(j.error||'Recovery service unavailable');
  return j;
}
export function RecoveryGroup({admin=false}:{admin?:boolean}) {
  const [data,setData]=useState<RecoveryState>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const load=async()=>{try{setData(await call(admin?'/admin':''));setError('');}catch(e){setError(String((e as Error).message));}};
  useEffect(()=>{void load();},[admin]);
  const action=async(path:string)=>{
    setBusy(true);setError('');
    try{await call(path,'POST');await load();}catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  if(admin && error==='not found') return null;
  return <div className="ios-group">
    <h3>{admin?'Recovery support':'Account recovery support'}</h3>
    <div className="ios-card">
      {error && <p className="req-empty" role="alert">{error}</p>}
      {!data && !error && <p className="req-empty">Loading…</p>}
      {data && <>
        <p className="req-empty">{admin?'Review verified user requests. Approval ends existing app sessions; no journal content or keys are shown.':'If your account has an email recovery copy, you can ask support to reset your app sessions. You will need access to your email to sign back in.'}</p>
        {!data.fresh && <p className="req-empty">For security, sign in with a new email code in a private browser window, then return to this page there. Approval or requests require sign-in within 10 minutes.</p>}
        {!admin && data.available === false && <p className="req-empty">No server recovery copy is available. Keep your own recovery phrase safe.</p>}
        {!admin && data.available && <div className="req-row"><button className="btn-primary" disabled={!data.fresh || busy || data.cases.some(c=>c.created_at>Date.now()-86400000)} onClick={()=>{if(confirm('Ask support to reset all seouk26 app sessions? Your journal is not deleted.'))void action('');}}>Request session recovery</button></div>}
        {data.cases.length===0 && <p className="req-empty">No recovery requests.</p>}
        {data.cases.map(c=><div className="req-row" key={c.id}>
          <div className="req-who"><b>{admin?c.email:'Recovery request'}</b><small>{status(c)} · {new Date(c.created_at).toLocaleString()}</small><small>Owner email: {c.owner_mail} {c.user_mail?' · User email: '+c.user_mail:''}</small>{admin && c.decided_by && <small>Decided by {c.decided_by}</small>}</div>
          {status(c)==='pending' && <div className="req-act">{admin?<><button className="btn-primary" disabled={!data.fresh||busy} onClick={()=>{if(confirm('End this user’s seouk26 app sessions?'))void action('/'+c.id+'/approve');}}>Approve reset</button><button className="btn-ghost" disabled={!data.fresh||busy} onClick={()=>void action('/'+c.id+'/dismiss')}>Dismiss</button></>:<button className="btn-ghost" disabled={!data.fresh||busy} onClick={()=>void action('/'+c.id+'/cancel')}>Cancel</button>}</div>}
        </div>)}
      </>}
      <div className="req-row"><button className="btn-ghost" disabled={busy} onClick={()=>void load()}>Refresh</button></div>
    </div>
    <p>Email accepted means the mail provider accepted it, not that it arrived in the inbox. Recovery does not revoke legacy Cloudflare Access tokens or erase offline copies.</p>
  </div>;
}
