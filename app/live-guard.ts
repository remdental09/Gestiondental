import { allocationForSession, ensureAllocations, settleAllocation } from "./niza-allocation-db.ts";
import {LIVE_LEASE_MS,LIVE_PROVIDER_MAX_SESSION_MS,LIVE_START_LEASE_MS,normalizeEfficiency} from "../lib/live-efficiency.ts";
import {closeLiveSideband} from "../lib/live-sideband.ts";
import {estimateLiveCostMicros} from "../lib/live-usage.ts";
import {recordAiUsage} from "../lib/ai-usage.ts";
type Statement={bind(...args:unknown[]):Statement;run():Promise<{meta?:{changes?:number}}>;first<T>():Promise<T|null>;all<T>():Promise<{results:T[]}>};
export type GuardDb={prepare(sql:string):Statement};
type Guard={owner_id:string;token:string;session_id:string|null;lease_until:number;hard_until:number;provider_until:number;state:string};
const changed=(r:{meta?:{changes?:number}})=>Boolean(r.meta?.changes);
export async function reserveLive(db:GuardDb,owner:string,token:string,now=Date.now()){
 const remove=db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND session_id IS NULL AND lease_until<=?").bind(owner,now);
 const insert=db.prepare("INSERT OR IGNORE INTO live_session_guard(owner_id,token,lease_until,hard_until) VALUES(?,?,?,?)").bind(owner,token,now+LIVE_START_LEASE_MS,now+LIVE_START_LEASE_MS);
 const batch=(db as GuardDb & {batch?:(statements:Statement[])=>Promise<Array<{meta?:{changes?:number}}>>}).batch;
 if(typeof batch==="function"){
  const results=await batch.call(db,[remove,insert]);
  return changed(results[1]);
 }
 await remove.run();
 return changed(await insert.run());
}
export async function abandonStart(db:GuardDb,owner:string,token:string){
 await db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND token=? AND session_id IS NULL").bind(owner,token).run();
}
export async function attachLive(db:GuardDb,owner:string,token:string,id:string,remaining:number,now=Date.now(),providerExpiresAt:unknown=null){
 const hard=now+Math.max(1,remaining)*1000;
 const providerUntil=typeof providerExpiresAt==="number"&&Number.isFinite(providerExpiresAt)&&providerExpiresAt*1000>now?Math.floor(providerExpiresAt*1000):0;
 const update=db.prepare("UPDATE live_session_guard SET session_id=?,state='active',lease_until=?,hard_until=?,provider_until=? WHERE owner_id=? AND token=? AND session_id IS NULL AND lease_until>?").bind(id,Math.min(hard,now+LIVE_LEASE_MS),hard,providerUntil,owner,token,now);
 const batch=(db as GuardDb & {batch?:(statements:Statement[])=>Promise<Array<{meta?:{changes?:number}}>>}).batch;
 if(typeof batch==="function"){
  const record=db.prepare("INSERT OR IGNORE INTO live_session_efficiency(session_id,owner_id,created_ms) SELECT session_id,owner_id,? FROM live_session_guard WHERE token=? AND owner_id=? AND session_id=? AND state='active'").bind(now,token,owner,id);
  return changed((await batch.call(db,[update,record]))[0]);
 }
 const attached=changed(await update.run());
 if(attached)await db.prepare("INSERT OR IGNORE INTO live_session_efficiency(session_id,owner_id,created_ms) VALUES(?,?,?)").bind(id,owner,now).run();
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
export async function closeGuard(db:GuardDb,owner:string,id:string,key:string,reason:string,now=Date.now(),fetcher:typeof fetch=fetch){
 const row=await db.prepare("SELECT owner_id,token,session_id,lease_until,hard_until,provider_until,state FROM live_session_guard WHERE owner_id=? AND session_id=?").bind(owner,id).first<Guard>();
 if(!row){
  // Si se perdió la respuesta anterior, sólo reconocer un cierre final de esta cuenta.
  return Boolean(await db.prepare("SELECT session_id FROM live_session_usage WHERE owner_id=? AND session_id=? AND status='final'").bind(owner,id).first());
 }
 const claimed=changed(await db.prepare("UPDATE live_session_guard SET state='closing',lease_until=? WHERE owner_id=? AND token=? AND session_id=? AND (state='closing' OR ?!='server_timeout' OR lease_until<=? OR hard_until<=?)").bind(now,owner,row.token,id,reason,now,now).run());
 if(!claimed)return false;
 const finalSaved=async()=>Boolean(await db.prepare("SELECT session_id FROM live_session_usage WHERE owner_id=? AND session_id=? AND status='final'").bind(owner,id).first());
 const release=async()=>{await db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND token=? AND session_id=?").bind(owner,row.token,id).run();return true;};
 const allocation=await allocationForSession(db,owner,id);
 // Personal allocations require a provider-confirmed close even if the browser reported final.
 if(!allocation&&await finalSaved())return release();
 const terminal=await closeLiveSideband(id,key,fetcher);
 if(terminal){
  const {usage}=terminal,closedAt=new Date();
  if(allocation)await settleAllocation(db,owner,id,usage.seconds);
  const sessionModel=(await db.prepare("SELECT model FROM live_session_usage WHERE owner_id=? AND session_id=?").bind(owner,id).first<{model:string}>().catch(()=>null))?.model;
  const updated=await db.prepare("UPDATE live_session_usage SET billable_seconds=?,active_seconds=?,standby_seconds=?,estimated_cost_micros=?,status='final',close_reason=?,finalized_at=?,updated_at=? WHERE owner_id=? AND session_id=? AND status!='final'").bind(usage.seconds,usage.active_seconds,usage.paused_seconds,estimateLiveCostMicros(usage.active_seconds,usage.paused_seconds,sessionModel),terminal.reason,closedAt.toISOString(),closedAt.toISOString(),owner,id).run();
  if(changed(updated))await recordAiUsage(db,owner,{audioSeconds:usage.seconds},closedAt);
  await db.prepare("UPDATE live_session_efficiency SET server_closed=1 WHERE owner_id=? AND session_id=?").bind(owner,id).run();
  return release();
 }
 if(!allocation&&await finalSaved())return release(); // browser final arrived during sideband attempt.
 // Separar el saldo personal de la confirmación del proveedor. La sesión sigue en el
 // barrido hasta confirmar su cierre. No tocar otra reserva, incluso si ya se reconectó.
 if(allocation){
  const seen=await db.prepare(`SELECT MAX(COALESCE(e.observed_seconds,0),COALESCE(u.billable_seconds,0)) AS seconds
    FROM niza_allocation_sessions s
    LEFT JOIN live_session_efficiency e ON e.session_id=s.session_id AND e.owner_id=s.owner_id
    LEFT JOIN live_session_usage u ON u.session_id=s.session_id AND u.owner_id=s.owner_id
    WHERE s.owner_id=? AND s.session_id=? AND s.state='held'`).bind(owner,id).first<{seconds:number}>();
  if(seen){
   const seconds=Math.min(allocation.reserved_seconds,Math.max(15,Math.ceil(Number(seen.seconds)||0)));
   await settleAllocation(db,owner,id,seconds,"close_unconfirmed_estimate");
  }
 }
 // A failed attach, 404/410 or socket close is NOT proof. Only the provider's explicit expiry
 // can bound an otherwise unconfirmed session. Preserve the distinction from observed final usage.
 if(row.provider_until>0&&now>=row.provider_until+10000){
  await db.prepare("UPDATE live_session_efficiency SET fallback_seconds=MAX(fallback_seconds,MAX(0,CAST((?-created_ms+999)/1000 AS INTEGER))) WHERE owner_id=? AND session_id=?").bind(row.provider_until,owner,id).run();
  await db.prepare("UPDATE live_session_usage SET status='unconfirmed',close_reason='provider_expired_unconfirmed',updated_at=? WHERE owner_id=? AND session_id=? AND status!='final'").bind(new Date(now).toISOString(),owner,id).run();
  return release();
 }
 // OpenAI hoy no devuelve expires_at (provider_until=0). Sin este tope la reserva quedaba «cerrando» para siempre y
 // bloqueaba «Activar distribución personal»: los minutos asignados en Configuración nunca se aplicaban.
 // Pasada la vida máxima de una sesión del proveedor ya no puede seguir facturando: se cobra lo observado
 // (navegador o latidos), no una hora inventada ni el saldo entero, y queda marcada como no confirmada.
 if(row.provider_until<=0){
  const seen=await db.prepare("SELECT e.created_ms AS created_ms,MAX(COALESCE(e.observed_seconds,0),COALESCE(u.billable_seconds,0)) AS seconds FROM live_session_efficiency e LEFT JOIN live_session_usage u ON u.owner_id=e.owner_id AND u.session_id=e.session_id WHERE e.owner_id=? AND e.session_id=?").bind(owner,id).first<{created_ms:number;seconds:number}>();
  const opened=Number(seen?.created_ms)||row.hard_until;
  if(now>=opened+LIVE_PROVIDER_MAX_SESSION_MS+10000){
   await db.prepare("UPDATE live_session_usage SET status='unconfirmed',close_reason='provider_lifetime_unconfirmed',updated_at=? WHERE owner_id=? AND session_id=? AND status!='final'").bind(new Date(now).toISOString(),owner,id).run();
   return release();
  }
 }
 return false;
}
/** Reserva de minutos que dejó una conversación anterior de la misma cuenta, revisada antes de abrir otra.
 * Un cierre sin confirmación de OpenAI dejaba la reserva tomada hasta una hora y cada inicio fallaba por el índice único.
 * Si esa conversación ya se cerró o dejó de dar señales, se cobra lo observado (mínimo 15 s, como todo cierre) y se libera.
 * Su fila en live_session_guard se conserva: el barrido sigue intentando cerrar la sesión en OpenAI.
 * «busy» = de verdad está abierta (u otra se está abriendo) en otra pestaña o equipo. */
export async function releaseStaleAllocation(db:GuardDb,owner:string,now=Date.now()):Promise<"free"|"busy">{
 await ensureAllocations(db);
 const hold=await db.prepare("SELECT s.token AS token,s.reserved_seconds AS reserved,g.state AS state,g.lease_until AS lease_until,MAX(COALESCE(e.observed_seconds,0),COALESCE(u.billable_seconds,0)) AS seconds FROM niza_allocation_sessions s LEFT JOIN live_session_guard g ON g.token=s.token LEFT JOIN live_session_efficiency e ON e.session_id=s.session_id AND e.owner_id=s.owner_id LEFT JOIN live_session_usage u ON u.session_id=s.session_id AND u.owner_id=s.owner_id WHERE s.owner_id=? AND s.state='held'").bind(owner).first<{token:string;reserved:number;state:string|null;lease_until:number|null;seconds:number}>();
 if(!hold)return "free";
 if(hold.state!==null&&hold.state!=="closing"&&Number(hold.lease_until)>now)return "busy";
 // Nunca más que lo reservado: una estimación no debe registrar exceso ni congelar el fondo.
 const charged=Math.min(hold.reserved,Math.max(15,Math.ceil(Number(hold.seconds)||0)));
 await db.prepare("UPDATE niza_allocation_sessions SET state='settled',charged_seconds=?,reason='superseded_estimate',closed_at=? WHERE token=? AND owner_id=? AND state='held'").bind(charged,new Date(now).toISOString(),hold.token,owner).run();
 return "free";
}
export async function sweepLiveGuards(db:GuardDb,key:string,now=Date.now()){
 await db.prepare("DELETE FROM live_session_guard WHERE session_id IS NULL AND lease_until<=?").bind(now).run();
 const rows=await db.prepare("SELECT owner_id,session_id FROM live_session_guard WHERE session_id IS NOT NULL AND (lease_until<=? OR hard_until<=? OR state='closing') ORDER BY lease_until LIMIT 20").bind(now,now).all<{owner_id:string;session_id:string}>();
 let closed=0;
 for(const row of rows.results)if(await closeGuard(db,row.owner_id,row.session_id,key,"server_timeout",now))closed++;
 return {checked:rows.results.length,closed,ok:closed===rows.results.length};
}
