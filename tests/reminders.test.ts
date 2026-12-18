import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { b64u, runReminders, validPushEndpoint } from '../worker/push';
import { scheduleFor } from '../src/lib/pushSchedule';
import type { Habit } from '../src/lib/habits';

const day = (date: string) => Date.parse(date+'T00:00:00Z')/86400000;
const at = (date: string, time='07:30') => new Date(date+'T'+time+':00Z');
async function fixture() {
  const sql = new DatabaseSync(':memory:');
  for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())
    sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const prepare = (statement:string,args:any[]=[]):any => ({
    bind:(...v:any[])=>prepare(statement,v),
    all:async()=>({results:sql.prepare(statement).all(...args)}),
    run:async()=>({meta:{changes:Number(sql.prepare(statement).run(...args).changes)}})
  });
  const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']) as CryptoKeyPair;
  const pub=b64u(new Uint8Array(await crypto.subtle.exportKey('raw',kp.publicKey)));
  const d=(await crypto.subtle.exportKey('jwk',kp.privateKey)).d!;
  const ua=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']) as CryptoKeyPair;
  const uaPub=b64u(new Uint8Array(await crypto.subtle.exportKey('raw',ua.publicKey)));
  const addSub=(id:string)=>sql.prepare('INSERT INTO push_subs VALUES(?,?,?,?,?,?)').run(id,'vault','https://fcm.googleapis.com/fcm/send/'+id,uaPub,b64u(new Uint8Array(16)),0);
  addSub('a');
  const add=(rid:string,opts:{once?:number;start?:number;end?:number;every?:number}={})=>sql.prepare('INSERT INTO push_times(user_pubkey,rid,minute,days,every,start_day,tz,once_day,end_day) VALUES(?,?,?,?,?,?,?,?,?)').run('vault',rid,450,127,opts.every??1,opts.start??0,'UTC',opts.once??null,opts.end??null);
  const env={DB:{prepare},VAPID_PUBLIC:pub,VAPID_PRIVATE:d,VAPID_SUBJECT:'mailto:owner@example.test'} as any;
  return {sql,env,add,addSub};
}
afterEach(()=>vi.unstubAllGlobals());
describe('reminder cron against real SQLite migrations',()=>{
  it('fires a single-date task once, not a year later, and deduplicates repeated cron ticks per device',async()=>{
    const f=await fixture(); f.addSub('b');f.add('task',{once:day('2026-12-18')});
    const fetch=vi.fn(async()=>new Response(null,{status:201}));vi.stubGlobal('fetch',fetch);
    expect(await runReminders(f.env,at('2026-12-18'))).toMatchObject({sent:2,failed:0});
    expect(await runReminders(f.env,at('2026-12-18','07:31'))).toMatchObject({sent:0});
    expect(await runReminders(f.env,at('2027-12-19'))).toMatchObject({sent:0});
    expect(fetch).toHaveBeenCalledTimes(2);
    f.sql.prepare('DELETE FROM push_subs WHERE id=?').run('a');
    expect(f.sql.prepare('SELECT sub_id FROM push_receipts').all()).toEqual([{sub_id:'b'}]);
  });
  it('respects habit start and end and every-N-days; catches a missed minute',async()=>{
    const f=await fixture(); f.add('habit',{start:day('2026-12-18'),end:day('2026-12-20'),every:2});
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:201})));
    expect((await runReminders(f.env,at('2026-12-16'))).sent).toBe(0);
    expect((await runReminders(f.env,at('2026-12-18','07:33'))).sent).toBe(1);
    expect((await runReminders(f.env,at('2026-12-19'))).sent).toBe(0);
    expect((await runReminders(f.env,at('2026-12-20'))).sent).toBe(1);
    expect((await runReminders(f.env,at('2026-12-22'))).sent).toBe(0);
  });
  it('does not count a failed push as accepted, retries, and removes expired subscriptions',async()=>{
    const f=await fixture();f.add('morning');
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:503})));
    expect(await runReminders(f.env,at('2026-12-18'))).toMatchObject({sent:0,failed:1});
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:201})));
    expect(await runReminders(f.env,at('2026-12-18','07:31'))).toMatchObject({sent:1,failed:0});
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:410})));
    expect(await runReminders(f.env,at('2026-12-19'))).toMatchObject({sent:0});
    expect(f.sql.prepare('SELECT count(*) n FROM push_subs').get()).toEqual({n:0});
  });
  it('only accepts known push services; habit dates shift together at midnight',()=>{
    expect(validPushEndpoint('https://web.push.apple.com/Q')).toBe(true);
    expect(validPushEndpoint('https://fcm.googleapis.com.evil.example/Q')).toBe(false);
    expect(validPushEndpoint('https://127.0.0.1/Q')).toBe(false);
    const h={id:'h',start:'2026-12-18',end:'2026-12-20',time:'00:05',remind:{on:true,before:10},repeat:{kind:'daily'}} as Habit;
    expect(scheduleFor([h],x=>x)).toEqual([{rid:'h',minute:1435,days:127,start:day('2026-12-17'),end:day('2026-12-19')}]);
  });
});
