"use client";
import {useState,useSyncExternalStore} from "react";
import {NizaDiagnosticHistory} from "@/components/niza-diagnostic-history";
import {NizaDiagnosticRecovery} from "@/components/niza-diagnostic-recovery";
import {intelligentDiagnostics} from "@/lib/live-diagnostic-intelligence";
import {readNizaTraces,subscribeNizaTraces,clearNizaTraces,stageLabels,traceCodeLabels,traceFinding,type DiagnosticTrace} from "@/lib/live-diagnostic-trace";
import {summarizeDiagnosticSamples,type DiagnosticRow,type DiagnosticSample} from "@/lib/live-diagnostics";
import {clearNizaDiagnostics,readNizaDiagnostics,subscribeNizaDiagnostics} from "@/lib/live-diagnostic-memory";

const labels:Record<string,string>={dictation:"Motor de dictado clínico",chart:"Odontograma",periodontal:"Motor periodontal",agenda:"Agenda",images:"Imagenología",records:"Fichas y evoluciones",specialists:"Motores especializados",navigation:"Navegación"};
const statusText={ok:"Comprobado",warning:"Validación pendiente",error:"Fallo",untested:"Sin probar"} as const;
const statusClass={ok:"text-green-800",warning:"text-amber-800",error:"text-red-800",untested:"text-[#625568]"} as const;
const empty:DiagnosticSample[]=[];
const emptyTraces:DiagnosticTrace[]=[];
const order=["live","orchestrator","db","r2","catalog","dictation","chart","periodontal","agenda","images","records","specialists","navigation","vision","calendar"];
export function NizaDiagnostics({canDevelop=false}:{canDevelop?:boolean}){
 const samples=useSyncExternalStore(subscribeNizaDiagnostics,readNizaDiagnostics,()=>empty);
 const traces=useSyncExternalStore(subscribeNizaTraces,readNizaTraces,()=>emptyTraces);
 const [rows,setRows]=useState<DiagnosticRow[]>([]);
 const [basic,setBasic]=useState<DiagnosticRow[]>([]);
 const [serverDeveloper,setServerDeveloper]=useState(false);
 const [reportStatus,setReportStatus]=useState("");
 const technical=canDevelop&&serverDeveloper;
 const [at,setAt]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const run=async()=>{
   setBusy(true);setError("");setRows([]);setBasic([]);setAt("");setServerDeveloper(false);setReportStatus("");
   try{
     const res=await fetch("/api/live/diagnostics",{method:"POST",credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(15000)});
     const body=await res.json() as {mode?:"developer"|"user";rows?:DiagnosticRow[];basic?:DiagnosticRow[];checkedAt?:string};
     if(!res.ok||!Array.isArray(body.rows)||typeof body.checkedAt!=="string")throw Error("diagnostic");
     const dev=canDevelop&&body.mode==="developer";
     setServerDeveloper(dev);setRows(dev?body.rows:[]);
     setBasic(body.mode==="developer"?(Array.isArray(body.basic)?body.basic:[]):body.rows);
     setAt(body.checkedAt);
   }catch{setError("No se pudo completar el diagnóstico. No se verificó el estado de los motores.");}
   finally{setBusy(false);}
 };
 const summary=summarizeDiagnosticSamples(samples);
 const findings=technical?intelligentDiagnostics(rows,samples):[];
 const priorityLabel={critical:"Crítica",high:"Alta",medium:"Media",info:"Informativa"};
 const certaintyLabel={observed:"Evidencia observada",hypothesis:"Hipótesis por comprobar",pending:"Validación pendiente"};
 const copyReport=async()=>{
   const report=["Reporte de disponibilidad de Niza",at?"Comprobación: "+at:"Sin comprobación ejecutada.",...basic.map(row=>row.label+": "+statusText[row.status]),"Describe el problema sin incluir nombres, RUT ni información clínica."].join("\n");
   try{await navigator.clipboard.writeText(report);setReportStatus("Reporte copiado. Puedes compartirlo con soporte.");}catch{setReportStatus("No se pudo copiar el reporte. Informa a soporte sin incluir datos clínicos.");}
 };
 return <section className="min-w-0 space-y-3 rounded-2xl border border-[#ccb7a6] bg-gradient-to-br from-[#fffaf5] via-[#f3eae4] to-[#f7f1eb] p-4 shadow-sm" data-testid="niza-diagnostics">
  <div className="flex flex-wrap items-start justify-between gap-2">
    <div className="min-w-0"><h3 className="font-semibold text-[#2f2940]">Estado de Niza</h3><p className="text-xs text-[#625568]">Comprueba la disponibilidad de los servicios, sin modificar fichas ni citas.</p></div>
    <button type="button" onClick={()=>void run()} disabled={busy} className="min-h-11 rounded-lg bg-[#51366f] px-4 py-2 text-sm font-medium text-white hover:bg-[#432b60] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#51366f] disabled:opacity-50" data-testid="niza-diagnostics-run">{busy?"Comprobando…":"Comprobar estado"}</button>
  </div>
  {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
  {at&&<p className="text-xs text-[#625568]" role="status">Última comprobación: {new Date(at).toLocaleString("es-CL",{timeZone:"America/Santiago"})}</p>}
  {basic.length>0&&<ul className="space-y-1" aria-label="Estado de servicios">
   {basic.map(row=><li key={row.id} className="min-w-0 rounded-lg border border-[#e6d9cf] bg-[#fffbf7] p-2.5">
     <div className="flex flex-wrap items-baseline justify-between gap-x-2"><strong className="text-sm text-[#2f2940]">{row.label}</strong><span className={"text-xs font-semibold "+statusClass[row.status]}>{statusText[row.status]}</span></div>
     <p className="text-xs text-[#625568]">{row.detail}</p>
   </li>)}
  </ul>}
  <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={()=>void copyReport()} className="min-h-11 rounded-lg border border-[#ccb7a6] bg-[#f5ebe2] px-3 py-2 text-xs font-medium text-[#51366f] hover:bg-[#ebdcd2]">Copiar reporte para soporte</button>{reportStatus&&<span role="status" className="text-xs text-[#625568]">{reportStatus}</span>}</div>
  {technical&&<details className="min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3e7df] p-3" data-testid="niza-diagnostics-developer"><summary className="cursor-pointer break-words rounded-lg bg-[#ebdcd2] px-3 py-3 text-sm font-semibold text-[#2f2940]">Autodiagnóstico técnico · desarrollador</summary>
  {rows.length>0&&<ul className="space-y-1" aria-label="Comprobaciones internas">
    {[...rows].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)).map(row=><li key={row.id} className="min-w-0 rounded-lg border border-[#e6d9cf] bg-[#fffbf7] p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2"><strong className="text-sm text-[#2f2940]">{labels[row.id]??row.label}</strong><span className={"text-xs font-semibold "+statusClass[row.status]}>{statusText[row.status]}{typeof row.ms==="number"?" · "+row.ms+" ms":""}</span></div>
      <p className="break-words text-xs text-[#625568]">{row.detail}</p>
    </li>)}
  </ul>}
  <div className="min-w-0 space-y-2 rounded-xl border border-[#dac9bc] bg-[#f9f0e9] p-3" data-testid="niza-intelligent-diagnostics">
    <h4 className="text-sm font-semibold text-[#2f2940]">Diagnóstico inteligente y recomendaciones</h4>
    <p className="text-xs text-[#625568]">Reglas sobre las comprobaciones y métricas de esta pestaña. Distingue hechos de hipótesis; no ejecuta reparaciones ni llama a IA.</p>
    {findings.length===0&&<p className="text-xs text-[#625568]">No se detectaron incidencias con la evidencia disponible. Esto no certifica el funcionamiento completo.</p>}
    {findings.map(finding=><article key={finding.id} className="min-w-0 space-y-1 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-3 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><strong className="text-sm">{finding.title}</strong><span className={finding.priority==="critical"?"font-semibold text-red-800":finding.priority==="high"?"font-semibold text-amber-800":"text-[#625568]"}>Prioridad {priorityLabel[finding.priority].toLowerCase()}</span></div>
      <p className="font-medium text-[#51366f]">{certaintyLabel[finding.certainty]}</p>
      <p><strong>Evidencia:</strong> {finding.evidence}</p>
      <p><strong>Origen posible:</strong> {finding.cause}</p>
      <p><strong>Acción sugerida:</strong> {finding.recommendation}</p>
    </article>)}
  </div>
  <div className="min-w-0 space-y-2 rounded-xl border border-[#dac9bc] bg-[#f9f0e9] p-3" data-testid="niza-diagnostic-traces">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-[#2f2940]">Trazas por etapa</h4><button type="button" disabled={!traces.length} onClick={clearNizaTraces} className="text-xs text-[#51366f] underline disabled:opacity-50">Limpiar trazas</button></div>
    <p className="text-xs text-[#625568]">Últimas 20 de hasta 100 operaciones de la pestaña. Solo etapas, códigos y tiempos; no se conservan pacientes ni textos. Un paso sin instrumentación no prueba su éxito ni su fallo.</p>
    {!traces.length&&<p className="text-xs text-[#625568]">Todavía no hay trazas observadas.</p>}
    {traces.slice(-20).reverse().map((trace,index)=>{const finding=traceFinding(trace);return <details key={index} className="min-w-0 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs">
      <summary className="cursor-pointer font-medium">{labels[trace.group]} · {finding?finding.stage+" — "+finding.code:"Sin fallo detectado en pasos registrados"}</summary>
      {finding&&<p className="mt-1 text-[#625568]">{finding.recommendation}</p>}
      <ol className="mt-2 space-y-1">{trace.points.map((point,i)=><li key={i} className="flex flex-wrap justify-between gap-x-2"><span>{stageLabels[point.stage]}: {traceCodeLabels[point.code]}</span><span>{point.ms} ms</span></li>)}</ol>
    </details>;})}
  </div>
  <div className="min-w-0 space-y-2 rounded-xl border border-[#dac9bc] bg-[#f9f0e9] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-[#2f2940]">Actividad observada en esta pestaña</h4><button type="button" onClick={clearNizaDiagnostics} disabled={!samples.length} className="text-xs text-[#51366f] underline disabled:opacity-50">Limpiar métricas</button></div>
    <p className="text-xs text-[#625568]">Últimas 100 acciones conocidas. Sin argumentos, nombres, identificadores ni textos clínicos. Se pierde al recargar. Una lectura observada no equivale a una escritura verificada.</p>
    {summary.map(s=><div key={s.group} className="rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs">
       <div className="flex flex-wrap justify-between gap-1"><strong>{labels[s.group]}</strong><span>{s.count?s.count+" acciones · "+s.meanMs+" ms promedio":"Sin acciones observadas"}</span></div>
       {s.count>0&&<p className="mt-1 text-[#625568]">{s.verified} guardados verificados · {s.failures} fallos · {s.conflicts} contradicciones · {s.partial} parciales · {s.unverified} sin verificar</p>}
    </div>)}
  </div>
  <NizaDiagnosticHistory />
  <NizaDiagnosticRecovery />
  </details>}
 </section>;
}
