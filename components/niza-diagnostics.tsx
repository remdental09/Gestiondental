"use client";
import {useState,useSyncExternalStore} from "react";
import {summarizeDiagnosticSamples,type DiagnosticRow,type DiagnosticSample} from "@/lib/live-diagnostics";
import {clearNizaDiagnostics,readNizaDiagnostics,subscribeNizaDiagnostics} from "@/lib/live-diagnostic-memory";

const labels:Record<string,string>={dictation:"Motor de dictado clínico",chart:"Odontograma",periodontal:"Motor periodontal",agenda:"Agenda",images:"Imagenología",records:"Fichas y evoluciones",specialists:"Motores especializados",navigation:"Navegación"};
const statusText={ok:"Comprobado",warning:"Validación pendiente",error:"Fallo",untested:"Sin probar"} as const;
const statusClass={ok:"text-green-800",warning:"text-amber-800",error:"text-red-800",untested:"text-[#6b6a7c]"} as const;
const empty:DiagnosticSample[]=[];
const order=["live","orchestrator","db","r2","catalog","dictation","chart","periodontal","agenda","images","records","specialists","navigation","vision","calendar"];
export function NizaDiagnostics(){
 const samples=useSyncExternalStore(subscribeNizaDiagnostics,readNizaDiagnostics,()=>empty);
 const [rows,setRows]=useState<DiagnosticRow[]>([]);
 const [at,setAt]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const run=async()=>{
   setBusy(true);setError("");setRows([]);setAt("");
   try{
     const res=await fetch("/api/live/diagnostics",{method:"POST",credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(15000)});
     const body=await res.json() as {rows?:DiagnosticRow[];checkedAt?:string};
     if(!res.ok||!Array.isArray(body.rows)||typeof body.checkedAt!=="string")throw Error("diagnostic");
     setRows(body.rows);setAt(body.checkedAt);
   }catch{setError("No se pudo completar el diagnóstico. No se verificó el estado de los motores.");}
   finally{setBusy(false);}
 };
 const summary=summarizeDiagnosticSamples(samples);
 return <section className="min-w-0 space-y-3 rounded-xl border border-[#e2dfea] p-4" data-testid="niza-diagnostics">
  <div className="flex flex-wrap items-start justify-between gap-2">
    <div className="min-w-0"><h3 className="font-semibold text-[#2b2540]">Autodiagnóstico de Niza</h3><p className="text-xs text-[#6b6a7c]">Pruebas internas sin abrir fichas, gastar IA ni modificar citas.</p></div>
    <button type="button" onClick={()=>void run()} disabled={busy} className="rounded-lg bg-[#473a6d] px-3 py-2 text-sm font-medium text-white disabled:opacity-50" data-testid="niza-diagnostics-run">{busy?"Comprobando…":"Ejecutar diagnóstico"}</button>
  </div>
  {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
  {at&&<p className="text-xs text-[#6b6a7c]" role="status">Última comprobación: {new Date(at).toLocaleString("es-CL",{timeZone:"America/Santiago"})}</p>}
  {rows.length>0&&<ul className="space-y-1" aria-label="Comprobaciones internas">
    {[...rows].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)).map(row=><li key={row.id} className="min-w-0 rounded-lg bg-[#f7f6fa] p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2"><strong className="text-sm text-[#2b2540]">{labels[row.id]??row.label}</strong><span className={"text-xs font-semibold "+statusClass[row.status]}>{statusText[row.status]}{typeof row.ms==="number"?" · "+row.ms+" ms":""}</span></div>
      <p className="break-words text-xs text-[#6b6a7c]">{row.detail}</p>
    </li>)}
  </ul>}
  <div className="space-y-2 border-t border-[#e2dfea] pt-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-[#2b2540]">Actividad observada en esta pestaña</h4><button type="button" onClick={clearNizaDiagnostics} disabled={!samples.length} className="text-xs text-[#473a6d] underline disabled:opacity-50">Limpiar métricas</button></div>
    <p className="text-xs text-[#6b6a7c]">Últimas 100 acciones conocidas. Sin argumentos, nombres, identificadores ni textos clínicos. Se pierde al recargar. Una lectura observada no equivale a una escritura verificada.</p>
    {summary.map(s=><div key={s.group} className="rounded-lg border border-[#e2dfea] p-2 text-xs">
       <div className="flex flex-wrap justify-between gap-1"><strong>{labels[s.group]}</strong><span>{s.count?s.count+" acciones · "+s.meanMs+" ms promedio":"Sin acciones observadas"}</span></div>
       {s.count>0&&<p className="mt-1 text-[#6b6a7c]">{s.verified} guardados verificados · {s.failures} fallos · {s.conflicts} contradicciones · {s.partial} parciales · {s.unverified} sin verificar</p>}
    </div>)}
  </div>
 </section>;
}
