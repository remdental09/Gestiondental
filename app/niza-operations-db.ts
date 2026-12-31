import { retention, validOperation, type Operation } from "../lib/niza-operations.ts";
import { chileDay, reportScope, type Report, type ReportFilter, type Bucket } from "../lib/niza-operation-report.ts";

export const upsert = `INSERT INTO niza_operations
  (id,flow,at_ms,day,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,points)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET result=excluded.result,signal=excluded.signal,ms=excluded.ms,
    requested=excluded.requested,confirmed=excluded.confirmed,checked=excluded.checked,points=excluded.points
  WHERE niza_operations.result='running' AND excluded.result!='running'
    AND niza_operations.flow=excluded.flow AND niza_operations.tool=excluded.tool AND niza_operations.at_ms=excluded.at_ms`;
export const bindings=(v:Operation)=>[v.id,v.flow,v.at,chileDay(v.at),v.build,v.platform,v.browser,v.mode,v.tool,
  v.result,v.signal,v.ms,v.requested,v.confirmed,v.checked,JSON.stringify(v.points.map(({stage,code,ms,budgetDiagnostic,timeline,recordingFor,recordingId})=>({stage,code,ms,...(budgetDiagnostic?{budgetDiagnostic}:{}),...(timeline?{timeline}:{}),...(recordingFor?{recordingFor}:{}),...(recordingId?{recordingId}:{})})))];

/** ¿Existe en D1 exactamente este evento? Acredita que un audio corresponde a una operación registrada. */
export async function operationExists(db:D1Database,event:Operation){
  // «stalled» es la misma proyección de una operación sin cierre que usa el Centro.
  const row=event.result==="stalled"?{...event,result:"running" as const}:event;
  return !!await db.prepare(`SELECT 1 FROM niza_operations WHERE id=? AND flow=? AND at_ms=? AND day=? AND build=?
    AND platform=? AND browser=? AND mode=? AND tool=? AND result=? AND signal=? AND ms=? AND requested=?
    AND confirmed=? AND checked IS ? AND points=?`).bind(...bindings(row)).first();
}

export async function recordOperations(db:D1Database,batch:Operation[],now=Date.now()){
  const statements=batch.map(v=>db.prepare(upsert).bind(...bindings(v)));
  statements.push(db.prepare("DELETE FROM niza_operations WHERE rowid IN (SELECT rowid FROM niza_operations WHERE at_ms<? LIMIT 500)").bind(now-retention));
  // El acuse acredita el evento concreto, incluso ante un reintento o un inicio tardío.
  // No basta con que el lote complete sin error: el UPSERT puede no modificar la fila.
  if(!batch.length)return [];
  statements.push(db.prepare("SELECT id,flow,at_ms,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,points FROM niza_operations WHERE id IN ("+batch.map(()=>"?").join(",")+")").bind(...batch.map(e=>e.id)));
  const read=(await db.batch<Record<string,unknown>>(statements)).at(-1)?.results??[];
  return batch.filter(v=>read.some(r=>r.id===v.id&&r.flow===v.flow&&r.at_ms===v.at&&r.tool===v.tool&&
    r.build===v.build&&r.platform===v.platform&&r.browser===v.browser&&r.mode===v.mode&&
    r.requested===v.requested&&r.confirmed===v.confirmed&&r.checked===v.checked&&r.result===v.result&&r.signal===v.signal&&r.ms===v.ms&&r.points===bindings(v).at(-1)))
    .map(({id,result})=>({id,result}));
}
const fields="id,flow,at_ms AS at,build,platform,browser,mode,tool,result,signal,ms,requested,confirmed,checked,points";
function decode(items:Record<string,unknown>[],now:number){
  return items.flatMap(item=>{
    try{
      const v={...item,points:JSON.parse(String(item.points))};
      return validOperation(v,now,retention)?[v]:[];
    }catch{return [];}
  });
}
export async function flowHistory(db:D1Database,id:string,now=Date.now()){
  const rows=await db.prepare("SELECT "+fields+" FROM niza_operations WHERE flow=? AND at_ms>=? ORDER BY at_ms LIMIT 101")
    .bind(id,now-retention).all<Record<string,unknown>>();
  const events=decode(rows.results.slice(0,100),now);
  for(const event of events)if(event.result==="running"&&event.at<=now-180000)event.result="stalled";
  return {events,hasMore:rows.results.length>100};
}
export async function operationReport(db:D1Database,f:ReportFilter,now=Date.now()):Promise<Report>{
  const {where,values}=reportScope(f,now);
  // Sin resultado a los tres minutos. El registro sigue abierto si el desenlace llega tarde.
  const projection=`(SELECT id,flow,at_ms,day,build,platform,browser,mode,tool,
    CASE WHEN result='running' AND at_ms<=? THEN 'stalled' ELSE result END AS result,
    signal,ms,requested,confirmed,checked,points FROM niza_operations)`;
  const cutoff=now-180000;
  // Agregados sobre todo el intervalo. Solo la lista detallada tiene límite.
  const [summary,latest,versions]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT platform,tool,result,signal,count(*) AS n,sum(ms) AS elapsed,
      sum(requested) AS requested,sum(confirmed) AS confirmed,sum(coalesce(checked,0)) AS checked,
      sum(instr(points,'"stage":"intake_create","code":"ok"')>0) AS created,
      sum(instr(points,'"stage":"mail_ack","code":"ok"')>0) AS accepted,
      sum(instr(points,'"stage":"issued_check","code":"ok"')>0) AS issued,
      sum(CASE WHEN ms>=10000 THEN 1 ELSE 0 END) AS slow FROM ${projection}`+
      where+" GROUP BY platform,tool,result,signal").bind(cutoff,...values),
    db.prepare("SELECT "+fields+" FROM "+projection+where+" ORDER BY at_ms DESC LIMIT 61").bind(cutoff,...values),
    db.prepare("SELECT DISTINCT build FROM niza_operations WHERE at_ms>=? ORDER BY build DESC LIMIT 150").bind(now-retention),
  ]);
  return {now,totals:summary.results as unknown as Bucket[],recent:decode(latest.results.slice(0,60),now),
    hasMore:latest.results.length>60,builds:versions.results.map(r=>Number(r.build))};
}

