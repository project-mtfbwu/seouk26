import { useRef,useState } from 'react';
import { exportJournalBackup,restoreJournalBackup } from '../lib/store';

export function BackupGroup(){
 const input=useRef<HTMLInputElement>(null);const [busy,setBusy]=useState(false);const [msg,setMsg]=useState('');
 const backup=async(local=false)=>{
  setBusy(true);setMsg('');
  try{
   const result=await exportJournalBackup(local);
   const url=URL.createObjectURL(result.file),a=document.createElement('a');
   a.href=url;a.download='seouk26-'+new Date().toISOString().slice(0,10)+'.skb';a.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);setMsg('Backup created: '+result.rows+' records, '+result.media+' recordings. Save the file and keep your recovery phrase separately.');
  }catch(e){setMsg((e as Error).message);}finally{setBusy(false);}
 };
 const restore=async(file:File)=>{
  setBusy(true);setMsg('');
  try{
   const result=await restoreJournalBackup(file,s=>confirm('Verified backup: '+s.rows+' records, '+s.media+' recordings, '+s.conflicts+' conflict records. Restore missing records only? Existing records will not be overwritten.'));
   if(result)setMsg('Restored '+result.restored+' records. '+result.skipped+' existing or deleted records skipped. Sync will upload restored records.');
  }catch(e){setMsg((e as Error).message);}finally{setBusy(false);if(input.current)input.current.value='';}
 };
 return <div className="ios-group"><h3>Journal backup</h3><div className="ios-card">
  <div className="req-row"><button className="btn-primary" disabled={busy} onClick={()=>void backup()}>Export full backup</button></div>
  <div className="req-row"><button className="btn-ghost" disabled={busy} onClick={()=>{if(confirm('Export only what this device currently has? Unsynced material on other devices may be missing.'))void backup(true);}}>Export device copy</button></div>
  <div className="req-row"><button className="btn-ghost" disabled={busy} onClick={()=>input.current?.click()}>Restore backup</button><input ref={input} type="file" accept=".skb,application/octet-stream" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void restore(f);}}/></div>
  {busy && <p className="req-empty" role="status">Working… Keep seouk26 open.</p>}{msg && <p className="req-empty" role="status">{msg}</p>}
 </div><p>Encrypted backup for this journal, up to 256 MB. Requires the original journal key to restore. Existing notes and deleted records are not overwritten. Public share links are not recreated.</p></div>;
}
