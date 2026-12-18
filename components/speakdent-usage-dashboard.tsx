"use client";
import {useEffect,useState} from "react";
import {usageReport,usageLabels,durationLabels,type UsageRow} from "@/lib/visit-usage-report";
const label=(key:string)=>usageLabels[key]??key;
const sourceLabels:Record<string,string>={api:"Operaciones",menu:"Menú",voz:"Niza",formulario:"Formulario",turnos:"Turnos",habla:"Voz"};
const bandLabels:Record<string,string>={uno:"1",dos:"2",tres:"3",cuatroMas:"4 o más",salida:"Salida sin guardar",verificado:"Verificado",error:"Error"};
function Bars({items}:{items:Array<{label:string;total:number}>}){
 const max=Math.max(1,...items.map(i=>i.total));
 if(!items.length)return <p className="text-sm text-[#6b6a7c]">Sin datos registrados.</p>;
 return <ul className="space-y-2">{items.map((i,index)=><li key={index} className="text-sm">
  <div className="flex justify-between gap-3"><span>{i.label}</span><span className="tabular-nums">{i.total.toLocaleString("es-CL")}</span></div>
  <div className="mt-1 h-2 rounded-full bg-[#eee8e4]"><div className="h-2 rounded-full bg-[#685887]" style={{width:(i.total/max*100)+"%"}}/></div>
 </li>)}</ul>;
}
export function SpeakDentUsageDashboard(){
 const [rows,setRows]=useState<UsageRow[]|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");
 const [selection,setSelection]=useState("");
 async function load(signal?:AbortSignal){
  setLoading(true);setError("");
  try{
   const res=await fetch("/api/visit-usage",{cache:"no-store",credentials:"same-origin",signal});
   const body=await res.json() as {counts?:UsageRow[];error?:string};
   if(!res.ok||!Array.isArray(body.counts))throw Error(body.error||"No se pudieron cargar las métricas.");
   setRows(body.counts);
  }catch(e){if(signal?.aborted)return;setRows(null);setError(e instanceof Error?e.message:"No se pudieron cargar las métricas.");}
  finally{if(!signal?.aborted)setLoading(false);}
 }
 useEffect(()=>{const controller=new AbortController();void load(controller.signal);return ()=>controller.abort();},[]);
 const report=usageReport(rows??[]);
 const task=report.tasks.find(t=>t.key===selection)??report.tasks[0];
 const card="rounded-lg border border-[#dbd2ca] bg-white p-4";
 const duration=(items:Array<{seconds:number;total:number}>)=>items.filter(i=>i.total>0).map(i=>({label:durationLabels[i.seconds],total:i.total}));
 return <section className="space-y-4 rounded-xl border border-[#dbd2ca] bg-[#f8f2ec] p-4 md:p-5" data-testid="speakdent-usage-dashboard">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-lg font-semibold">Uso global de SpeakDent</h3><p className="text-sm text-[#6b6a7c]">Últimos 30 días · actividad agregada de todos los usuarios autenticados.</p></div>
   <button type="button" disabled={loading} onClick={()=>void load()} className="rounded-lg border bg-white px-3 py-2 text-sm">{loading?"Cargando…":"Actualizar uso"}</button>
  </div>
  {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
  {!loading&&!error&&rows!==null&&!report.hasData&&<p className="text-sm">Aún no hay eventos registrados en este período.</p>}
  {report.hasData&&<>
   <div className="grid gap-3 sm:grid-cols-3">
    {[["Preguntas repetidas",report.repeated],["Salidas de formularios",report.exits],["Correcciones de evolución",report.corrections]].map(([name,value])=><div key={name} className={card}><p className="text-sm text-[#6b6a7c]">{name}</p><p className="text-2xl font-semibold">{Number(value).toLocaleString("es-CL")}</p></div>)}
   </div>
   <div className="grid gap-3 md:grid-cols-2">
    <div className={card}><h4 className="mb-3 font-semibold">Funciones por operaciones</h4><Bars items={report.tasks.map(t=>({label:label(t.key),total:t.total}))}/></div>
    <div className={card}><h4 className="mb-3 font-semibold">Accesos desde el menú</h4><Bars items={report.menu.map(t=>({label:label(t.key),total:t.total}))}/></div>
    <div className={card}><h4 className="mb-3 font-semibold">Tiempo por operación</h4>
     {task?<><label className="mb-3 block text-sm">Operación<select value={task.key} onChange={e=>setSelection(e.target.value)} className="mt-1 w-full rounded border p-2">{report.tasks.map(t=><option key={t.key} value={t.key}>{label(t.key)}</option>)}</select></label>
      <Bars items={duration(task.duration)}/><p className="mt-2 text-xs text-[#6b6a7c]">Tiempo de solicitud al servidor por rangos. {task.accepted} respuestas aceptadas.</p></>:<p className="text-sm">Sin operaciones registradas.</p>}
    </div>
    <div className={card}><h4 className="mb-3 font-semibold">Clics o toques por formulario</h4><Bars items={report.clicks.map(t=>({label:bandLabels[t.key]??t.key,total:t.total}))}/>
     {report.formsByTask.map(t=><details key={t.key} className="mt-2 border-t pt-2"><summary className="cursor-pointer text-sm">{label(t.key)} · {t.total}</summary><div className="mt-2"><Bars items={t.bands.map(b=>({label:bandLabels[b.key]??b.key,total:b.total}))}/></div></details>)}</div>
    <div className={card}><h4 className="mb-3 font-semibold">Intercambios con Niza por tarea</h4><Bars items={report.exchanges.map(t=>({label:bandLabels[t.key]??t.key,total:t.total}))}/>
     {report.turnsByTask.map(t=><details key={t.key} className="mt-2 border-t pt-2"><summary className="cursor-pointer text-sm">{label(t.key)} · {t.total}</summary><div className="mt-2"><Bars items={t.bands.map(b=>({label:bandLabels[b.key]??b.key,total:b.total}))}/></div></details>)}</div>
    <div className={card}><h4 className="mb-3 font-semibold">Preguntas de Niza</h4><p className="text-sm">{report.questions} preguntas registradas, {report.repeated} repetidas por aproximación.</p>
     <div className="mt-3"><Bars items={report.voice.map(t=>({label:label(t.key),total:t.total}))}/></div><p className="mt-2 text-xs text-[#6b6a7c]">Resultados de herramientas de voz por función.</p>
    </div>
   </div>
   <div className={card}><h4 className="mb-3 font-semibold">Secuencias frecuentes</h4>
    {report.sequences.length?<ol className="space-y-2 text-sm">{report.sequences.map(s=><li key={[s.source,s.previous,s.task].join(":")} className="flex flex-wrap justify-between gap-2 border-b pb-2"><span>{label(s.previous)} → {label(s.task)} <small className="text-[#6b6a7c]">· {sourceLabels[s.source]??s.source}</small></span><span>{s.total}</span></li>)}</ol>:<p className="text-sm">Sin secuencias registradas.</p>}
    <p className="mt-2 text-xs text-[#6b6a7c]">Acciones consecutivas de la misma fuente dentro de cinco minutos.</p>
   </div>
   <div className={card}><h4 className="mb-3 font-semibold">Tiempo de voz por tarea verificada</h4>
    {report.speechByTask.length?report.speechByTask.map(t=><details key={t.key} className="border-b py-2"><summary className="cursor-pointer text-sm">{label(t.key)} · {t.total} registros</summary><div className="mt-3"><Bars items={duration(t.duration)}/></div></details>):<p className="text-sm">Sin mediciones de voz.</p>}
    <p className="mt-2 text-xs text-[#6b6a7c]">Tiempo hablado estimado en tareas verificadas. {report.otherSpeech} registros con resultado parcial o error se excluyen. No representa costo ni duración total de conexión.</p>
   </div>
   <p className="text-xs text-[#6b6a7c]">Las fuentes pueden medir la misma acción. Las salidas y repeticiones son indicios, no errores confirmados. La cobertura depende de los eventos instrumentados. No se muestran datos clínicos ni identidades.</p>
  </>}
 </section>;
}
