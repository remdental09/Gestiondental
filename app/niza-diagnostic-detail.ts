import {readFilters,reportScope,type ReportFilter} from "../lib/niza-operation-report.ts";
import {validOperation,retention,platforms,tools,results,signals,type Operation} from "../lib/niza-operations.ts";
import {causalFinding,causalReasons} from "../lib/niza-causal-trace.ts";
import {incident} from "../lib/niza-incident.ts";
import {engineLabels} from "../lib/niza-engine-health.ts";
import {engineReport} from "./niza-engine-health-db.ts";
import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
import {incidentVault} from "../lib/niza-audio-vault.ts";
import {libraryOwner,readRuns} from "./niza-replay.ts";
import {libraryReport} from "../lib/niza-voice-library.ts";
import {readReal,summarizeReal} from "./niza-real-incidents.ts";

const limitRows=25;
const keys=["period","platform","mode","area","action","status","build","step","day","limit","offset","flowPrefix","eventOffset"];
export const detailTool={name:"read_niza_diagnostic_detail",
 description:"Recorridos técnicos reales, causas y etapas, motores, automejora e informes de simulación. Solo lectura; filtra por fecha, versión, dispositivo, acción o referencia técnica de ocho caracteres. No devuelve fichas, nombres, transcripciones, audio, capturas ni identificadores clínicos. Los límites y exclusiones indican evidencia incompleta.",
 inputSchema:{type:"object",properties:{period:{type:"string",enum:["24h","7d","30d"]},platform:{type:"string",enum:["pc","ios","android"]},mode:{type:"string",enum:["hands","screen","quiet","text","voice"]},area:{type:"string"},action:{type:"string"},status:{type:"string"},build:{type:"string",pattern:"^[0-9]{1,13}$"},step:{type:"string"},day:{type:"string",pattern:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$"},limit:{type:"integer",minimum:1,maximum:5},offset:{type:"integer",minimum:0,maximum:500},flowPrefix:{type:"string",pattern:"^[0-9a-f]{8}$"},eventOffset:{type:"integer",minimum:0,maximum:500}},additionalProperties:false},
 annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
type DetailArgs={filter:ReportFilter;limit:number;offset:number;eventOffset:number;flowPrefix?:string};
export function parseDetailArgs(value:unknown):DetailArgs|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const record=value as Record<string,unknown>;
 if(Object.keys(record).some(k=>!keys.includes(k)))return null;
 const {limit=3,offset=0,eventOffset=0,flowPrefix,...rest}=record;
 if(typeof limit!=="number"||!Number.isSafeInteger(limit)||limit<1||limit>5||
 typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0||offset>500||
 typeof eventOffset!=="number"||!Number.isSafeInteger(eventOffset)||eventOffset<0||eventOffset>500||eventOffset>0&&!flowPrefix||
 flowPrefix!==undefined&&(typeof flowPrefix!=="string"||!/^[0-9a-f]{8}$/.test(flowPrefix)))return null;
 const params=new URLSearchParams();
 for(const [k,v] of Object.entries(rest)){if(typeof v!=="string"||v.length>64)return null;params.set(k,v);}
 if(!params.has("status"))params.set("status",flowPrefix?"":"issues");
 const filter=readFilters(params);return filter?{filter,limit,offset,eventOffset,...(typeof flowPrefix==="string"?{flowPrefix}:{})}:null;
}
const fields="id,flow,at_ms AS at,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,points";
function decode(rows:Record<string,unknown>[],now:number){
 const events:Operation[]=[];
 for(const row of rows){try{const entry={...row,points:JSON.parse(String(row.points))};
   if(!validOperation(entry,now,retention)||entry.at>now)continue;
   events.push({...entry,result:entry.result==="running"&&entry.at<=now-180000?"stalled":entry.result});
 }catch{/* Datos fuera del contrato se excluyen. */}}
 return events.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function project(event:Operation,start:number,now:number){
 // El contrato de validación es cerrado. Nunca devolver la fila, UUID, usuario ni texto del dictado.
 const {build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked}=event;
 return {offsetMs:event.at-start,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,
  points:event.points.map(({stage,code,ms,budgetDiagnostic,timeline})=>({stage,code,ms,...(budgetDiagnostic?{budgetDiagnostic}:{}),...(timeline?{timeline}:{})})),
  cause:causalFinding(event),diagnosis:incident(event,now)};
}
export async function detailJourneys(db:D1Database,args:DetailArgs,now:number){
 const {where,values}=reportScope(args.filter,now);
 // Se seleccionan recorridos distintos con anclas que cumplen el filtro, no filas repetidas.
 const projection=`(SELECT flow,at_ms,day,build,platform,browser,mode,tool,signal,points,
 CASE WHEN result='running' AND at_ms<=? THEN 'stalled' ELSE result END AS result FROM niza_operations)`;
 const prefix=args.flowPrefix?" AND substr(flow,1,8)=?":"";
 const selected=await db.prepare("SELECT flow,MAX(at_ms) AS last FROM "+projection+where+" AND at_ms<=?"+prefix+
 " GROUP BY flow ORDER BY last DESC,flow LIMIT ? OFFSET ?").bind(now-180000,...values,now,...(args.flowPrefix?[args.flowPrefix]:[]),args.limit+1,args.offset).all<{flow:string;last:number}>();
 const journeys=[];
 let excluded=0;
 for(const {flow} of selected.results.slice(0,args.limit)){
  if(typeof flow!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(flow)){excluded++;continue;}
  const rows=await db.prepare("SELECT "+fields+" FROM niza_operations WHERE flow=? AND at_ms BETWEEN ? AND ? ORDER BY at_ms,id LIMIT ? OFFSET ?")
    .bind(flow,now-retention,now,limitRows+1,args.eventOffset).all<Record<string,unknown>>();
  const events=decode(rows.results.slice(0,limitRows),now).filter(e=>e.flow===flow);
  const missing=Math.min(rows.results.length,limitRows)-events.length;
  if(!events.length){excluded+=missing;continue;}
  // Referencia abreviada para el panel de diagnóstico, no es un ID de ficha.
  const start=events[0].at;
  journeys.push({reference:flow.slice(0,8),startHour:Math.floor(start/3600000)*3600000,events:events.map(e=>project(e,start,now)),
    eventOffset:args.eventOffset,nextEventOffset:rows.results.length>limitRows?args.eventOffset+limitRows:null,
    excluded:missing,truncated:rows.results.length>limitRows,partial:args.eventOffset>0||missing>0||rows.results.length>limitRows});
 }
 return {filter:args.filter,offset:args.offset,limit:args.limit,journeys,excluded,hasMore:selected.results.length>args.limit};
}
export async function detailEngines(db:D1Database,now:number){
 const fields=["build","loads","peak","avgMs","maxMs","failures","timeouts","rejected","sizeErrors","transport","incomplete","recoveries","splits","last","maxTools"] as const;
 const rows=await engineReport(db,now);
 const valid=rows.filter(r=>Object.hasOwn(engineLabels,r.engine)&&Object.hasOwn(platforms,r.platform)&&fields.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&r.last<=now);
 const safe=valid.slice(0,100).map(r=>({engine:r.engine,platform:r.platform,...Object.fromEntries(fields.map(k=>[k,r[k]]))}));
 return {rows:safe,truncated:valid.length>100,excluded:rows.length-valid.length};
}
// Solo un resumen técnico persistido por el laboratorio; no se abren clips, capturas, fuentes ni claves de pacientes.
function nightSummary(raw:unknown,now:number){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>,n=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
 if(!n(r.at)||r.at>now||r.at<now-retention||!n(r.total)||!n(r.flows)||!n(r.excluded)||!n(r.proposals)||typeof r.truncated!=="boolean"||!Array.isArray(r.patterns))return null;
 const patterns=r.patterns.filter((p:unknown)=>{
   if(!Array.isArray(p)||p.length!==2||typeof p[0]!=="string"||!n(p[1]))return false;
   const [tool,result,signal,cause,...rest]=p[0].split("/");
   return !rest.length&&Object.hasOwn(tools,tool)&&Object.hasOwn(results,result)&&Object.hasOwn(signals,signal)&&Object.hasOwn(causalReasons,cause);
 }).slice(0,150).map(([code,count])=>[code,count]);
 return {at:r.at,total:r.total,flows:r.flows,truncated:r.truncated||patterns.length!==r.patterns.length,excluded:r.excluded,proposals:r.proposals,patterns};
}
async function readNight(bucket:R2Bucket|undefined,now:number){
 if(!bucket)return {status:"unavailable"};
 try{const item=await bucket.get("niza-sim/v2/real-night");if(!item)return {status:"missing"};
  if(item.size>128000)return {status:"unavailable"};
  const report=nightSummary(await item.json(),now);return report?{status:"available",report}:{status:"unavailable"};
 }catch{return {status:"unavailable"};}
}
export async function ownVisualStatus(bucket:R2Bucket|undefined,secret:string|undefined,ownerId:string,now:number){
 // OAuth acredita la identidad personal, no un espacio compartido. Nunca aceptar un scope del cliente.
 const scope="personal";
 if(!bucket||!secret||!ownerId)return {scope,status:"unavailable"};
 const digest=(v:unknown)=>budgetPdfDigest(new TextEncoder().encode(JSON.stringify(v)));
 try{
  const base=await digest([ownerId,ownerId]);
  const [vault,lessons]=await Promise.all([incidentVault(bucket,secret,await digest(["visual-v1",base])),incidentVault(bucket,secret,await digest(["visual-lessons-v1",base]))]);
  const [snapshots,marks]=await Promise.all([vault.list(now),lessons.list(now)]);
  return {scope,status:"available",backups:snapshots.entries.length,lessons:marks.entries.length,atLeastLimit:snapshots.entries.length===100||marks.entries.length===100,
   note:"Solo metadatos de tu espacio personal durante la retención. Las capturas y enseñanzas se revisan en SpeakDent."};
 }catch{return {scope,status:"unavailable"};}
}
/** Resultado de los ensayos con la voz del propio desarrollador: solo nombres de acciones y conteos. */
export async function ownVoiceReplays(bucket:R2Bucket|undefined,ownerId:string){
 if(!bucket||!ownerId)return {status:"unavailable"};
 try{return {status:"available",...libraryReport(await readRuns(bucket,await libraryOwner(ownerId)))};}
 catch{return {status:"unavailable"};}
}
export async function readDiagnosticDetail(db:D1Database,bucket:R2Bucket|undefined,args:DetailArgs,now=Date.now(),visual?:{secret?:string;ownerId:string}){
 const [journeys,engines,incidents,night,privateVisual,voiceReplays]=await Promise.all([
  detailJourneys(db,args,now),detailEngines(db,now),readReal(db,now).then(r=>summarizeReal(r,now)),readNight(bucket,now),
  ownVisualStatus(bucket,visual?.secret,visual?.ownerId??"",now),ownVoiceReplays(bucket,visual?.ownerId??""),
 ]);
 return {checkedAt:now,...journeys,engines:{period:"24h",...engines},automejora:{period:"24h",incidents,night,voiceReplays,proposalsMeaning:"patrones de reparación sugeridos, no parches verificados"},
  visual:{...privateVisual,description:"Los atascos, reintentos y etapas de rescate están en los recorridos. Capturas y audio no se exportan por este MCP."}};
}
