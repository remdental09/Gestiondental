"use client";
import {useState} from "react";
import {incidentCodeLabels,parseDiagnosticIncident,type IncidentBucket} from "@/lib/live-diagnostic-history";
import {stageLabels} from "@/lib/live-diagnostic-trace";
import type {IncidentPattern} from "@/lib/live-diagnostic-patterns";
const labels={dictation:"Dictado",chart:"Odontograma",periodontal:"Periodonto",agenda:"Agenda",images:"Imágenes",records:"Fichas",specialists:"Motores especializados",navigation:"Navegación"};
type History={from:string;to:string;retentionDays:number;rows:IncidentBucket[];truncated:boolean;patterns?:{recentFrom:string;recentTo:string;previousFrom:string;previousTo:string;total:number;patterns:IncidentPattern[]}};
const trendLabels={increased:"Más reportes",decreased:"Menos reportes",stable:"Sin variación",new:"Sin reportes en período anterior"};
const priorityLabels={critical:"Crítica",high:"Alta",medium:"Media"};
export function NizaDiagnosticHistory(){
 const [history,setHistory]=useState<History|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const load=async()=>{
  setBusy(true);setError("");setHistory(null);
  try{
   const res=await fetch("/api/live/diagnostic-history",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});
   const body=await res.json() as History;
   if(!res.ok||!Array.isArray(body.rows)||!body.rows.every(r=>!!parseDiagnosticIncident({group:r.group,stage:r.stage,code:r.code})&&/^\d{4}-\d{2}-\d{2}$/.test(r.day)&&Number.isSafeInteger(r.count)&&r.count>0))throw Error("history");
   setHistory(body);
  }catch{setError("No se pudo consultar el historial. No equivale a ausencia de incidencias.");}
  finally{setBusy(false);}
 };
 return <section className="min-w-0 space-y-2 rounded-xl border border-[#dac9bc] bg-[#f9f0e9] p-3 text-[#2f2940]" data-testid="niza-incident-history">
  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Historial de incidencias</h4><button type="button" onClick={()=>void load()} disabled={busy} className="min-h-11 rounded-lg border border-[#ccb7a6] bg-[#f5ebe2] px-3 py-2 text-xs font-medium text-[#51366f] hover:bg-[#ebdcd2] disabled:opacity-50">{busy?"Consultando…":"Consultar historial"}</button></div>
  <p className="text-xs text-[#625568]">Contadores diarios de dispositivos que lograron reportar. Sin pacientes, usuarios ni textos. Registro de mejor esfuerzo, no auditoría clínica. Retención de 90 días.</p>
  {error&&<p role="alert" className="text-xs text-red-800">{error}</p>}
  {history&&<>
    <section className="space-y-2 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-3" data-testid="niza-recurring-patterns">
      <h5 className="text-sm font-semibold">Patrones recurrentes y concentraciones</h5>
      <p className="text-xs text-[#625568]">Compara siete días completos con los siete anteriores; excluye hoy. Son reportes, no tasas de fallos ni causas confirmadas.</p>
      {history.patterns?<><p className="text-xs text-[#625568]">{history.patterns.recentFrom} a {history.patterns.recentTo} frente a {history.patterns.previousFrom} a {history.patterns.previousTo}.</p>
      {!history.patterns.patterns.length&&<p className="text-xs">No se alcanzaron los umbrales de recurrencia. Esto no prueba ausencia de errores.</p>}
      {history.patterns.total>history.patterns.patterns.length&&<p className="text-xs">Mostrando los 20 patrones prioritarios de {history.patterns.total}.</p>}
      {history.patterns.patterns.map(p=><article key={[p.group,p.stage,p.code].join("/")} className="space-y-1 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs">
        <div className="flex flex-wrap justify-between gap-2"><strong>{labels[p.group]} · {stageLabels[p.stage]}</strong><span>Prioridad {priorityLabels[p.priority].toLowerCase()}</span></div>
        <p>{incidentCodeLabels[p.code]} · {p.kind==="recurrent"?"Recurrente":"Concentración en un día"}</p>
        <p className="font-medium">{p.recent} reportes en {p.days} días · {p.previous} en período anterior</p>
        <p>{p.capped?"Contadores saturados: comparación limitada.":trendLabels[p.trend]}</p>
        <p><strong>Comprobación sugerida:</strong> {p.recommendation}</p>
      </article>)}</>:<p className="text-xs">Análisis no disponible.</p>}
    </section>
    <p className="text-xs text-[#625568]">{history.from} a {history.to} · {history.rows.length} grupos diarios{history.truncated?" · listado parcial (últimos 300 grupos)":""}</p>
    {!history.rows.length&&<p className="text-xs">No hay incidencias registradas en este período; no certifica disponibilidad.</p>}
    {history.rows.map(r=><div key={[r.day,r.group,r.stage,r.code].join("-")} className="min-w-0 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs">
       <div className="flex flex-wrap justify-between gap-1"><strong>{labels[r.group]} · {stageLabels[r.stage]}</strong><span>{r.count===10000?"10.000+":r.count} registros</span></div>
       <p className="text-[#625568]">{r.day} · {incidentCodeLabels[r.code]}</p>
    </div>)}
  </>}
 </section>;
}
