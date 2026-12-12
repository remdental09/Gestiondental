"use client";
import {useState} from "react";
import {incidentCodeLabels,parseDiagnosticIncident,type IncidentBucket} from "@/lib/live-diagnostic-history";
import {stageLabels} from "@/lib/live-diagnostic-trace";
const labels={dictation:"Dictado",chart:"Odontograma",periodontal:"Periodonto",agenda:"Agenda",images:"Imágenes",records:"Fichas",specialists:"Motores especializados",navigation:"Navegación"};
type History={from:string;to:string;retentionDays:number;rows:IncidentBucket[];truncated:boolean};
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
 return <section className="min-w-0 space-y-2 border-t border-[#e2dfea] pt-3" data-testid="niza-incident-history">
  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Historial de incidencias</h4><button type="button" onClick={()=>void load()} disabled={busy} className="rounded-lg border border-[#d9d5e4] px-3 py-2 text-xs font-medium disabled:opacity-50">{busy?"Consultando…":"Consultar historial"}</button></div>
  <p className="text-xs text-[#6b6a7c]">Contadores diarios de dispositivos que lograron reportar. Sin pacientes, usuarios ni textos. Registro de mejor esfuerzo, no auditoría clínica. Retención de 90 días.</p>
  {error&&<p role="alert" className="text-xs text-red-800">{error}</p>}
  {history&&<>
    <p className="text-xs text-[#6b6a7c]">{history.from} a {history.to} · {history.rows.length} grupos diarios{history.truncated?" · listado parcial (últimos 300 grupos)":""}</p>
    {!history.rows.length&&<p className="text-xs">No hay incidencias registradas en este período; no certifica disponibilidad.</p>}
    {history.rows.map(r=><div key={[r.day,r.group,r.stage,r.code].join("-")} className="min-w-0 rounded-lg border border-[#e2dfea] p-2 text-xs">
       <div className="flex flex-wrap justify-between gap-1"><strong>{labels[r.group]} · {stageLabels[r.stage]}</strong><span>{r.count===10000?"10.000+":r.count} registros</span></div>
       <p className="text-[#6b6a7c]">{r.day} · {incidentCodeLabels[r.code]}</p>
    </div>)}
  </>}
 </section>;
}
