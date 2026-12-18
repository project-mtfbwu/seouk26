import { linkedVault,type AccountEnv } from './account';
import { eraseShares,type ShareEnv } from './share';
import { freshSessionEmail } from './login';
import { ownersOf } from './members';

type Env=AccountEnv & ShareEnv;
export async function deletedVault(env:{DB:D1Database},pubkey:string){
 return !!await env.DB.prepare('SELECT 1 FROM deleted_vaults WHERE pubkey=?1').bind(pubkey).first();
}
export async function deleteLinkedAccount(req:Request,env:Env,pubkey:string){
 const email=await freshSessionEmail(req,env);
 if(!email)return {status:403 as const,error:'Sign in again with a fresh email code before deleting your account.'};
 if(ownersOf(env).includes(email))return {status:403 as const,error:'The owner account cannot be deleted here.'};
 const linked=await linkedVault(env,email);
 if(!linked||linked.pubkey!==pubkey)return {status:403 as const,error:'Open the journal linked to this email before deleting it.'};
 await env.DB.prepare("INSERT OR IGNORE INTO deleted_vaults(pubkey,status,started_at,account_id) SELECT ?1,'deleting',?2,?3 WHERE EXISTS(SELECT 1 FROM accounts WHERE id=?3 AND sealed=?4 AND passkeys IS ?5)").bind(pubkey,Date.now(),linked.id,linked.sealed,linked.passkeys).run();
 const revocation=await env.DB.prepare("SELECT 1 FROM deleted_vaults WHERE pubkey=?1 AND status='deleting' AND account_id=?2").bind(pubkey,linked.id).first();
 if(!revocation)return {status:409 as const,error:'Account changed during deletion. Reopen your journal and retry.'};
 // Revocation blocks new writes; keep the linked account until all R2 objects have been erased.
 // If R2 fails, the user can repeat the same authenticated operation safely.
 try {
  await eraseShares(env,pubkey);
  // Always list from the beginning after deletion; continuation cursors on an evolving list can skip objects.
  for(;;){
   const list=await env.MEDIA.list({prefix:pubkey+'/',limit:1000});
   if(!list.objects.length)break;
   await env.MEDIA.delete(list.objects.map(o=>o.key));
  }
  await env.DB.batch([
   ...['notes','blobs','ai_usage','push_subs','push_times'].map(t=>env.DB.prepare(`DELETE FROM ${t} WHERE user_pubkey=?1 AND EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=?1 AND status='deleting' AND account_id=?2)`).bind(pubkey,linked.id)),
   ...['access_requests','access_log','members','sessions','login_codes','login_sends','recovery_cases','mail_outbox','otp_delivery'].map(t=>env.DB.prepare(`DELETE FROM ${t} WHERE email=?1 AND EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=?2 AND status='deleting' AND account_id=?3)`).bind(email,pubkey,linked.id)),
   env.DB.prepare("DELETE FROM accounts WHERE id=?1 AND EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=?2 AND status='deleting' AND account_id=?1)").bind(linked.id,pubkey),
   env.DB.prepare("UPDATE deleted_vaults SET status='deleted',finished_at=?2,account_id=NULL WHERE pubkey=?1 AND status='deleting' AND account_id=?3").bind(pubkey,Date.now(),linked.id),
  ]);
  return {status:200 as const,ok:true};
 }catch{
  return {status:503 as const,error:'Deletion is incomplete. Your journal is blocked from new sync writes. Retry deletion when online.'};
 }
}
