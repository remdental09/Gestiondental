import {issues,validOperation,retention,type Operation} from "../lib/niza-operations.ts";
import {causalFinding} from "../lib/niza-causal-trace.ts";
import {developerEmails} from "../lib/developer-dashboard.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {evidenceId} from "../lib/niza-audio-incident.ts";

const prefix="niza-sim/v3/source/",day=86400000;
const sourceKey=(e:Operation)=>prefix+new Date(e.at).toISOString().slice(0,10)+"/"+e.id;
export function actor(email:string,developers?:string){
 const index=Array.from(developerEmails(developers)).indexOf(email.trim().toLowerCase());
 return index<0?"Usuario":"Desarrollador "+(index+1);
}
// Solo se conserva el grupo de la sesión autenticada. No persistir la cuenta, la clínica ni el identificador de sesión Live.
export async function tagIncidents(bucket:R2Bucket,events:Operation[],accepted:{id:string;result:string}[],source:string){
 await Promise.all(events.filter(e=>(issues.includes(e.result)||e.result==="running")&&
   accepted.some(a=>a.id===e.id&&a.result===e.result)).map(e=>
   bucket.put(sourceKey(e),"1",{onlyIf:{etagDoesNotMatch:"*"},customMetadata:{source,flow:e.flow,at:String(e.at)}})));
}
export async function cleanupSources(bucket:R2Bucket,now:number){
 const page=await bucket.list({prefix,limit:500});
 const old=page.objects.filter(o=>o.uploaded.getTime()<now-retention).map(o=>o.key);
 if(old.length)await bucket.delete(old);
}
const fields="id,flow,at_ms AS at,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,points";
export async function readReal(db:D1Database,now:number,id?:string){
 if(id!==undefined&&!evidenceId(id))throw Error("id");
 const params=id?[id,now-retention,now]:[now-day,now,...issues,now-180000];
 const where=id?"id=? AND at_ms BETWEEN ? AND ?":
   "at_ms BETWEEN ? AND ? AND (result IN ("+issues.map(()=>"?").join(",")+") OR (result='running' AND at_ms<=?))";
 const rows=await db.prepare("SELECT "+fields+" FROM niza_operations WHERE "+where+" ORDER BY at_ms DESC,id DESC LIMIT 501").bind(...params).all<Record<string,unknown>>();
 const events:Operation[]=[];
 for(const row of rows.results.slice(0,500)){
   try{
     const e={...row,points:JSON.parse(String(row.points))};
     if(!validOperation(e,now,retention))continue;
     if(e.result==="running"&&e.at<=now-180000)e.result="stalled";
     if(issues.includes(e.result))events.push(e);
   }catch{/* La fila sin validar no sale del servidor. */}
 }
 return {events,truncated:rows.results.length>500,excluded:Math.min(rows.results.length,500)-events.length};
}
export function summarizeReal(report:Awaited<ReturnType<typeof readReal>>,at:number){
 const {events,truncated,excluded}=report;
 const patterns=new Map<string,number>();
 for(const e of events){
   const code=[e.tool,e.result,e.signal,causalFinding(e).reason].join("/");
   patterns.set(code,(patterns.get(code)??0)+1);
 }
 return {at,total:events.length,flows:new Set(events.map(e=>e.flow)).size,truncated,excluded,
    proposals:learningReport(events,truncated,at).failures.length,patterns:[...patterns]};
}
export async function realPanel(db:D1Database,bucket:R2Bucket,id?:string,offset=0){
 const at=Date.now(),report=await readReal(db,at,id);
 const rows=report.events.slice(offset,offset+60);
 const cases=await Promise.all(rows.map(async event=>{
   let source="Sin atribución";
   try{
     const m=(await bucket.head(sourceKey(event)))?.customMetadata;
     if(m&&m.flow===event.flow&&m.at===String(event.at)&&/^(Usuario|Desarrollador [1-9][0-9]*)$/.test(m.source))source=m.source;
   }catch{/* Nunca deducir la cuenta por hora o dispositivo. */}
   return {event,source};
 }));
 return {...summarizeReal(report,at),cases,offset};
}
