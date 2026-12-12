import {LIVE_LEASE_MS,LIVE_START_LEASE_MS,normalizeEfficiency} from "../lib/live-efficiency.ts";
type Statement={bind(...args:unknown[]):Statement;run():Promise<{meta?:{changes?:number}}>;first<T>():Promise<T|null>;all<T>():Promise<{results:T[]}>};
export type GuardDb={prepare(sql:string):Statement};
type Guard={owner_id:string;token:string;session_id:string|null;lease_until:number;hard_until:number;state:string};
const changed=(r:{meta?:{changes?:number}})=>Boolean(r.meta?.changes);
export async function reserveLive(db:GuardDb,owner:string,token:string,now=Date.now()){
 await db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND session_id IS NULL AND lease_until<=?").bind(owner,now).run();
 return changed(await db.prepare("INSERT OR IGNORE INTO live_session_guard(owner_id,token,lease_until,hard_until) VALUES(?,?,?,?)").bind(owner,token,now+LIVE_START_LEASE_MS,now+LIVE_START_LEASE_MS).run());
}
export async function abandonStart(db:GuardDb,owner:string,token:string){
 await db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND token=? AND session_id IS NULL").bind(owner,token).run();
}
export async function attachLive(db:GuardDb,owner:string,token:string,id:string,remaining:number,now=Date.now()){
 const hard=now+Math.max(1,remaining)*1000;
 const attached=changed(await db.prepare("UPDATE live_session_guard SET session_id=?,state='active',lease_until=?,hard_until=? WHERE owner_id=? AND token=? AND session_id IS NULL AND lease_until>?").bind(id,Math.min(hard,now+LIVE_LEASE_MS),hard,owner,token,now).run());
 if(attached)await db.prepare("INSERT INTO live_session_efficiency(session_id,owner_id,created_ms) VALUES(?,?,?)").bind(id,owner,now).run();
 return attached;
}
export async function reportEfficiency(db:GuardDb,owner:string,id:string,metrics:unknown,now=Date.now()){
 const row=await db.prepare("SELECT created_ms FROM live_session_efficiency WHERE session_id=? AND owner_id=?").bind(id,owner).first<{created_ms:number}>();
 const m=row&&normalizeEfficiency(metrics,(now-row.created_ms)/1000);
 if(m)await db.prepare("UPDATE live_session_efficiency SET observed_seconds=?,speech_seconds=?,work_seconds=?,quiet_seconds=? WHERE session_id=? AND owner_id=? AND observed_seconds<=? AND speech_seconds<=? AND work_seconds<=? AND quiet_seconds<=?").bind(m.observed,m.speech,m.work,m.quiet,id,owner,m.observed,m.speech,m.work,m.quiet).run();
}
export async function heartbeatLive(db:GuardDb,owner:string,id:string,metrics:unknown,now=Date.now()){
 const renewed=changed(await db.prepare("UPDATE live_session_guard SET lease_until=MIN(hard_until,?) WHERE owner_id=? AND session_id=? AND state='active' AND lease_until>? AND hard_until>?").bind(now+LIVE_LEASE_MS,owner,id,now,now).run());
 if(!renewed)return false;
 await reportEfficiency(db,owner,id,metrics,now);
 return true;
}
export async function hangupLive(id:string,key:string,fetcher:typeof fetch=fetch){
 try{
  const response=await fetcher("https://api.openai.com/v1/live/sessions/"+encodeURIComponent(id)+"/hangup",{method:"POST",headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(5000)});
  return response.ok||response.status===404||response.status===410;
 }catch{return false;}
}
export async function closeGuard(db:GuardDb,owner:string,id:string,key:string,reason:string,now=Date.now(),fetcher:typeof fetch=fetch){
 const row=await db.prepare("SELECT owner_id,token,session_id,lease_until,hard_until,state FROM live_session_guard WHERE owner_id=? AND session_id=?").bind(owner,id).first<Guard>();
 if(!row)return false;
 const claimed=changed(await db.prepare("UPDATE live_session_guard SET state='closing',lease_until=? WHERE owner_id=? AND token=? AND session_id=? AND (state='closing' OR ?!='server_timeout' OR lease_until<=? OR hard_until<=?)").bind(now,owner,row.token,id,reason,now,now).run());
 if(!claimed)return false;
 if(!await hangupLive(id,key,fetcher))return false; // fail closed; do not allow a second billed session.
 const closedAt=Date.now();
 await db.prepare("UPDATE live_session_efficiency SET server_closed=1,fallback_seconds=MAX(fallback_seconds,MAX(0,CAST((?-created_ms+999)/1000 AS INTEGER))) WHERE owner_id=? AND session_id=?").bind(closedAt,owner,id).run();
 await db.prepare("UPDATE live_session_usage SET status='unconfirmed',close_reason=?,updated_at=? WHERE owner_id=? AND session_id=? AND status!='final'").bind(reason,new Date(closedAt).toISOString(),owner,id).run();
 await db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND token=? AND session_id=?").bind(owner,row.token,id).run();
 return true;
}
export async function sweepLiveGuards(db:GuardDb,key:string,now=Date.now()){
 await db.prepare("DELETE FROM live_session_guard WHERE session_id IS NULL AND lease_until<=?").bind(now).run();
 const rows=await db.prepare("SELECT owner_id,session_id FROM live_session_guard WHERE session_id IS NOT NULL AND (lease_until<=? OR hard_until<=? OR state='closing') ORDER BY lease_until LIMIT 20").bind(now,now).all<{owner_id:string;session_id:string}>();
 let closed=0;
 for(const row of rows.results)if(await closeGuard(db,row.owner_id,row.session_id,key,"server_timeout",now))closed++;
 return {checked:rows.results.length,closed};
}
