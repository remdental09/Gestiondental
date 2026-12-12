import {env} from "cloudflare:workers";
import {patternWindows,recurrentPatterns,type PatternCounts} from "@/lib/live-diagnostic-patterns";
import {incidentDay,incidentCutoff,INCIDENT_LIMIT,INCIDENT_BUCKET_CAP,type DiagnosticIncident,type IncidentBucket} from "@/lib/live-diagnostic-history";
export const NIZA_HISTORY_DDL="CREATE TABLE IF NOT EXISTS niza_incident_daily (day TEXT NOT NULL, motor TEXT NOT NULL, stage TEXT NOT NULL, code TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day,motor,stage,code))";
let ready:Promise<void>|null=null;
let cleanedDay="";
async function database(){
 const db=env.DB;
 if(!db)throw Error("Historial no disponible");
 ready??=db.prepare(NIZA_HISTORY_DDL).run().then(()=>undefined).catch(error=>{ready=null;throw error;});
 await ready;return db;
}
/** Únicamente contadores técnicos globales, separados de las tablas clínicas. Sin identidad de usuario. */
export async function addDiagnosticIncident(incident:DiagnosticIncident,now=new Date()){
 const db=await database(),day=incidentDay(now);
 if(cleanedDay!==day){
  await db.prepare("DELETE FROM niza_incident_daily WHERE day < ?").bind(incidentCutoff(day)).run();
  cleanedDay=day;
 }
 await db.prepare("INSERT INTO niza_incident_daily(day,motor,stage,code,count) VALUES(?,?,?,?,1) ON CONFLICT(day,motor,stage,code) DO UPDATE SET count=MIN(niza_incident_daily.count+1,?)")
  .bind(day,incident.group,incident.stage,incident.code,INCIDENT_BUCKET_CAP).run();
}
export async function listDiagnosticIncidents(now=new Date()){
 const db=await database(),day=incidentDay(now),from=incidentCutoff(day);
 const {results}=await db.prepare("SELECT day,motor AS \"group\",stage,code,count FROM niza_incident_daily WHERE day >= ? AND day <= ? ORDER BY day DESC,count DESC,motor,stage,code LIMIT ?")
  .bind(from,day,INCIDENT_LIMIT+1).all<IncidentBucket>();
 return {from,to:day,rows:results.slice(0,INCIDENT_LIMIT),truncated:results.length>INCIDENT_LIMIT};
}

/** Consulta todos los grupos del período, sin depender del límite visual de 300 filas del historial. */
export async function listDiagnosticPatterns(now=new Date()){
 const db=await database(),windows=patternWindows(incidentDay(now));
 const {results}=await db.prepare("SELECT motor AS \"group\",stage,code,SUM(CASE WHEN day>=? THEN count ELSE 0 END) AS recent,SUM(CASE WHEN day<? THEN count ELSE 0 END) AS previous,SUM(CASE WHEN day>=? THEN 1 ELSE 0 END) AS days,SUM(CASE WHEN count>=? THEN 1 ELSE 0 END) AS capped FROM niza_incident_daily WHERE day>=? AND day<=? GROUP BY motor,stage,code")
  .bind(windows.recentFrom,windows.recentFrom,windows.recentFrom,INCIDENT_BUCKET_CAP,windows.previousFrom,windows.recentTo).all<PatternCounts>();
 return {...windows,...recurrentPatterns(results)};
}
