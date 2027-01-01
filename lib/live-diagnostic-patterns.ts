import {incidentCutoff,parseDiagnosticIncident,type DiagnosticIncident} from "./live-diagnostic-history.ts";
import type {DiagnosticGroup} from "./live-diagnostics.ts";

export const PATTERN_LIMIT=20;
export type PatternCounts=DiagnosticIncident&{recent:number;previous:number;days:number;capped:number};
export type IncidentPattern=PatternCounts&{kind:"recurrent"|"burst";trend:"increased"|"decreased"|"stable"|"new";priority:"critical"|"high"|"medium";recommendation:string};
export function patternWindows(today:string){
 return {recentFrom:incidentCutoff(today,8),recentTo:incidentCutoff(today,2),previousFrom:incidentCutoff(today,15),previousTo:incidentCutoff(today,9)};
}
const groupActions:Record<DiagnosticGroup,string>={
 dictation:"Revisar el puente de dictado, revisión y comprobante con una evolución ficticia.",
 chart:"Contrastar una marca ficticia por pieza y superficie con la relectura.",
 periodontal:"Comprobar el examen ficticio y su relectura.",
 agenda:"Contrastar una cita ficticia en ficha, agenda general y Google Calendar.",
 images:"Verificar identificación, permisos y carga de una imagen ficticia.",
 records:"Revisar identificación, filtros y paginación con una ficha ficticia.",
 specialists:"Reproducir la función especializada con datos ficticios.",
 navigation:"Reproducir la ruta y comparar el estado visible esperado.",
 budget:"Comprobar orden de guardado, identidad/revisión del borrador y recibo del folio con datos ficticios."
};
export function recurrentPatterns(raw:PatternCounts[]){
 const patterns:IncidentPattern[]=[];
 for(const row of raw){
  const incident=parseDiagnosticIncident({group:row.group,stage:row.stage,code:row.code});
  if(!incident||![row.recent,row.previous,row.days,row.capped].every(v=>Number.isSafeInteger(v)&&v>=0)||row.days>7||row.days>row.recent)continue;
  const kind=row.recent>=3&&row.days>=2?"recurrent":row.recent>=5&&row.days===1?"burst":null;
  if(!kind)continue;
  const trend=row.previous===0?"new":row.recent>row.previous?"increased":row.recent<row.previous?"decreased":"stable";
  const priority=incident.code==="conflict"?"critical":incident.code==="partial"||row.recent>=10?"high":"medium";
  const safety=incident.code==="conflict"||incident.code==="partial"||["write","post_read","result"].includes(incident.stage)?"No repetir escrituras sin comprobar el registro. ":"";
  const step=incident.code==="http_4xx"?"Revisar autorización, validación y respuesta HTTP; no asumir que todas las respuestas 4xx son problemas de permisos. ":incident.code==="http_5xx"?"Revisar registros del servidor y dependencias. ":incident.code==="timeout"?"Separar red, tiempo de espera y ejecución del motor. ":"";
  patterns.push({...incident,recent:row.recent,previous:row.previous,days:row.days,capped:row.capped,kind,trend,priority,recommendation:safety+step+groupActions[incident.group]});
 }
 const order={critical:0,high:1,medium:2};
 patterns.sort((a,b)=>order[a.priority]-order[b.priority]||b.recent-a.recent||b.days-a.days||[a.group,a.stage,a.code].join("/").localeCompare([b.group,b.stage,b.code].join("/")));
 return {total:patterns.length,patterns:patterns.slice(0,PATTERN_LIMIT)};
}
