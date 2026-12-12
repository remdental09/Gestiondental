import {diagnosticGroups,type DiagnosticGroup,type DiagnosticSample} from "./live-diagnostics.ts";
import {stageLabels,type DiagnosticTrace,type TraceStage} from "./live-diagnostic-trace.ts";

export const INCIDENT_RETENTION_DAYS=90;
export const INCIDENT_LIMIT=300;
export const INCIDENT_BUCKET_CAP=10000;
export const incidentCodes=["failed","timeout","network_or_exception","http_4xx","http_5xx","http_other","conflict","partial"] as const;
export type IncidentCode=typeof incidentCodes[number];
export type DiagnosticIncident={group:DiagnosticGroup;stage:TraceStage;code:IncidentCode};
export type IncidentBucket=DiagnosticIncident&{day:string;count:number};
const groups=new Set(Object.keys(diagnosticGroups));
const stages=new Set(Object.keys(stageLabels));
const codes=new Set<string>(incidentCodes);

/** Proyección cerrada. No admite mensajes, IDs, nombres, URL, fechas de cliente ni metadatos libres. */
export function parseDiagnosticIncident(raw:unknown):DiagnosticIncident|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const v=raw as Record<string,unknown>;
 if(Object.keys(v).length!==3||typeof v.group!=="string"||typeof v.stage!=="string"||typeof v.code!=="string"||!groups.has(v.group)||!stages.has(v.stage)||!codes.has(v.code))return null;
 return {group:v.group as DiagnosticGroup,stage:v.stage as TraceStage,code:v.code as IncidentCode};
}
/** Solo fallos explícitos, contradicciones o parciales. Excluye espera, bloqueos de seguridad y resultados ambiguos normales. */
export function incidentFromTrace(trace:DiagnosticTrace|null,sample:DiagnosticSample|null):DiagnosticIncident|null{
 if(!trace||!sample||trace.group!==sample.group||sample.outcome==="waiting")return null;
 if(sample.outcome==="conflict"||sample.outcome==="partial")return {group:trace.group,stage:"result",code:sample.outcome};
 const point=trace.points.find(p=>p.stage!=="result"&&codes.has(p.code));
 if(point)return parseDiagnosticIncident({group:trace.group,stage:point.stage,code:point.code});
 if(trace.points.some(p=>p.code==="blocked"))return null;
 if(sample.outcome==="failed"||trace.points.some(p=>p.stage==="result"&&p.code==="failed"))return {group:trace.group,stage:"result",code:"failed"};
 return null;
}
export function incidentDay(now=new Date()):string{return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function incidentCutoff(day:string,days=INCIDENT_RETENTION_DAYS):string{
 const date=new Date(day+"T12:00:00Z");date.setUTCDate(date.getUTCDate()-(days-1));return date.toISOString().slice(0,10);
}
export const incidentCodeLabels:Record<IncidentCode,string>={failed:"Fallo observado",timeout:"Tiempo de espera o cancelación",network_or_exception:"Excepción",http_4xx:"HTTP 4xx",http_5xx:"HTTP 5xx",http_other:"HTTP no exitosa",conflict:"Contradicción",partial:"Resultado parcial"};
