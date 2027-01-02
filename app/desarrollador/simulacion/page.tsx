"use client";

import {useEffect,useState} from "react";
import type {realPanel} from "@/app/niza-real-incidents";
import {NizaVoiceIncidents} from "@/components/niza-voice-incidents";
import NizaVoiceLibrary from "@/components/niza-voice-library";
import {Demonstrations} from "@/components/niza-demonstration";
import ConversationLab from "@/components/niza-conversation-lab";
import {operationStages,tools,results,signals,browsers,modes,platforms,type Operation} from "@/lib/niza-operations";
import {traceCodeLabels} from "@/lib/live-diagnostic-trace";
import {causalFinding,causalLabels,causalReasons} from "@/lib/niza-causal-trace";

type Panel=Awaited<ReturnType<typeof realPanel>>;
const when=(at:number)=>new Date(at).toLocaleString("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
function Timeline({event:e}:{event:Operation}){
 const {timeline,reason}=causalFinding(e);
 const steps=timeline?.events??[];
 const [index,setIndex]=useState(0),[playing,play]=useState(false);
 useEffect(()=>{
   if(!playing)return;
   if(index>=steps.length-1){play(false);return;}
   const timer=setTimeout(()=>setIndex(index+1),Math.max(250,Math.min(2000,steps[index+1][1]-steps[index][1])));
   return ()=>clearTimeout(timer);
 },[playing,index,steps]);
 return <div className="trace">
  <b>{tools[e.tool][1]} · {results[e.result]}</b>
  <p>{signals[e.signal]} · {e.ms} ms</p>
  <p>{causalReasons[reason]}</p>
  {steps.length>0?<><p>Secuencia registrada · Pausas abreviadas · Tiempos respecto de la llamada</p>
   <button onClick={()=>{if(index===steps.length-1)setIndex(0);play(!playing);}}>{playing?"Pausar":"Reproducir recorrido"}</button>
   <input type="range" aria-label="Etapa de la llamada" min={0} max={steps.length-1} value={index} onChange={e=>{play(false);setIndex(Number(e.target.value));}}/>
   <p role="status">{index+1} / {steps.length} · {steps[index][1]} ms · {causalLabels[steps[index][0]]}</p>
   {!!timeline?.dropped&&<p>Faltan {timeline.dropped} eventos de la cronología.</p>}</>:<p>Sin cronología del canal. No se conocen las palabras por los códigos técnicos.</p>}
  <details><summary>Etapas de la operación · {e.points.length}</summary>
   {e.points.map((p,i)=><p key={i}>{p.ms} ms · {operationStages[p.stage]} · {traceCodeLabels[p.code]}</p>)}
  </details>
  <small>Operación {e.id.slice(0,8)} · Versión {e.build?when(e.build):"sin identificar"}</small>
 </div>;
}
function Incident({entry,selected}:{entry:Panel["cases"][number];selected:boolean}){
 const {event:e,source}=entry;
 const [flow,setFlow]=useState<Operation[]>(),[error,setError]=useState(""),[more,setMore]=useState(false);
 async function history(){
  try{
   const r=await fetch("/api/live/operations?flow="+encodeURIComponent(e.flow),{cache:"no-store"});
   if(!r.ok)throw Error();
   const data=await r.json() as {events:Operation[];hasMore:boolean};
   setFlow(data.events.filter(x=>x.flow===e.flow));setMore(data.hasMore);
  }catch{setError("No se pudo consultar el recorrido.");}
 }
 return <details className="record" open={selected||undefined}>
  <summary><span>{tools[e.tool][1]} · {results[e.result]}</span>
   <small>{when(e.at)} · {platforms[e.platform]} · {browsers[e.browser]} · {modes[e.mode]} · {source}</small></summary>
  <Timeline event={e}/>
  <button onClick={()=>void history()}>Ver recorrido · {e.flow.slice(0,8)}</button>
  {error&&<p role="alert">{error}</p>}
  {flow?.map(x=><p key={x.id}>{x.id===e.id?"→ ":""}{when(x.at)} · {tools[x.tool][1]} · {results[x.result]} · {signals[x.signal]}</p>)}
  {more&&<p>Recorrido parcial. Solo se muestran las primeras 100 operaciones.</p>}
  <NizaVoiceIncidents eventId={e.id}/>
 </details>;
}
export default function SimulationPage(){
 const [demoScope,setDemoScope]=useState("");
 const [access,setAccess]=useState("loading"),[report,setReport]=useState<Panel>(),[selection,select]=useState(""),[offset,page]=useState(0);
 const [error,setError]=useState(""),[revision,refresh]=useState(0);
 useEffect(()=>{
  const c=new AbortController();
  void fetch("/api/live/operations?simulation=access",{cache:"no-store",signal:c.signal}).then(async r=>{
   const grant=await r.json();
   if(!r.ok||!grant||typeof grant!=="object"||!("authorized" in grant)||grant.authorized!==true)throw Error();
   if(!c.signal.aborted){
    if("demoScope" in grant&&typeof grant.demoScope==="string")setDemoScope(grant.demoScope);
    select(new URLSearchParams(location.search).get("evento")??"");setAccess("allowed");}
  }).catch(()=>{if(!c.signal.aborted)setAccess("denied");});
  return ()=>c.abort();
 },[]);
 useEffect(()=>{
   if(access!=="allowed")return;
   const c=new AbortController();setError("");setReport(undefined);
   const q=new URLSearchParams({real:"1",offset:String(offset)});
   if(selection)q.set("event",selection);
   void fetch("/api/live/simulation?"+q,{cache:"no-store",signal:c.signal}).then(async r=>{
     if(r.status===403){setAccess("denied");return;}
     if(!r.ok)throw Error();
     const data=await r.json() as Panel;
     if(!Array.isArray(data?.cases)||!Number.isSafeInteger(data.at)||!Number.isSafeInteger(data.total))throw Error();
     if(!c.signal.aborted)setReport(data);
   }).catch(()=>{if(!c.signal.aborted)setError("No pudimos leer los incidentes. Vuelve a actualizar.");});
   return ()=>c.abort();
 },[access,selection,offset,revision]);
 if(access!=="allowed")return <main className="mx-auto max-w-xl px-4 pt-10">
  <div className="surface">
   <h1 className="mb-3 text-xl font-semibold">Centro de Simulación</h1>
   {access==="loading"?<p role="status">Verificando acceso…</p>:<>
    <p role="alert" className="text-red-800">No se pudo verificar el acceso al simulador.</p>
    <a href="/desarrollador" className="mt-3 inline-flex min-h-11 items-center text-primary underline">Volver al panel del desarrollador</a>
   </>}
  </div>
 </main>;
 return <main className="nsim" data-testid="niza-simulation">
  <nav><a href="/desarrollador">← Panel del desarrollador</a></nav>
  <header><small>SPEAKDENT · CENTRO DE SIMULACIÓN</small><h1>Incidentes reales de Niza</h1>
   <p>Revisa lo que recibió el coordinador y dónde se detuvo. La reproducción recorre los eventos registrados sin repetir la acción clínica.</p>
   <button onClick={()=>refresh(n=>n+1)}>Actualizar incidentes</button>
   {selection&&<button onClick={()=>{history.replaceState(null,"",location.pathname);select("");page(0);}}>Ver últimas 24 horas</button>}
  </header>
  {!selection&&<Demonstrations demoScope={demoScope}/>}
  {!selection&&<NizaVoiceLibrary/>}
  <section><h2>{selection?"Operación seleccionada":"Últimas 24 horas"}</h2>
   {error?<p role="alert">{error}</p>:!report?<p role="status">Consultando operaciones…</p>:<>
    <p>{report.total} {report.total===1?"registro":"registros"} para revisar · {report.flows} {report.flows===1?"recorrido":"recorridos"} · {when(report.at)}</p>
    <small>Varias señales pueden corresponder a un mismo intento. Un bloqueo puede ser una protección válida. Sin atribución indica que falta un vínculo de cuenta verificado.</small>
    {report.truncated&&<p>Se muestran los últimos 500 registros.</p>}
    {!!report.excluded&&<p>Sin formato verificable · {report.excluded}</p>}
    {!report.cases.length&&<p role="status">Sin incidentes disponibles para esta consulta.</p>}
    {report.cases.map(entry=><Incident key={entry.event.id} entry={entry} selected={!!selection}/>)}
    {offset>0&&<button onClick={()=>page(offset-60)}>Anterior</button>}
    {offset+60<report.total&&<button onClick={()=>page(offset+60)}>Siguiente</button>}
   </>}
  </section>
  <section><h2>Captura de un solo atasco</h2>
   <p>Alternativa si no grabas todas tus sesiones. Activa la captura antes de iniciar la voz en esta pestaña. Solo se conserva el tramo de un atasco autorizado. Las grabaciones se vinculan por operación exacta.</p>
   <NizaVoiceIncidents/>
  </section>
  <details className="record"><summary>Seguimiento nocturno y grabaciones manuales</summary><ConversationLab/></details>
  <style>{`
   .nsim{max-width:920px;margin:auto;color:#143749;font:16px/1.5 system-ui;padding:20px 12px 60px;overflow-wrap:anywhere}
   .nsim *{box-sizing:border-box;max-width:100%;min-width:0}
   .nsim header{background:#103847;color:#fff;border-radius:20px;padding:22px;margin:18px 0}
   .nsim h1,.nsim h2{font-weight:700;line-height:1.2;margin:10px 0}
   .nsim h1{font-size:clamp(24px,4vw,32px)}.nsim h2{font-size:clamp(19px,3vw,23px)}
   .nsim [role=alert]{padding:12px;border-radius:10px;background:#fff2f2;color:#84212d}
   .nsim section,.nsim .record{border:1px solid #cbdde1;border-radius:14px;background:white;margin:14px 0;padding:clamp(10px,2vw,20px)}
   .nsim p{margin:10px 0}.nsim small{display:block;font-size:13px;font-weight:500;margin:5px 0}
   .nsim header small{color:#92ead5;letter-spacing:.08em}.nsim .record small{color:#446676}
   .nsim button,.nsim select{font:600 15px system-ui;background:#d9f4ee;border:1px solid #a4dace;color:#103e3c;margin:5px 5px 5px 0;padding:11px 13px;border-radius:10px;min-height:44px;cursor:pointer;white-space:normal}
   .nsim summary,.nsim a{cursor:pointer;color:#185669;font-weight:700}.nsim .trace{margin:14px 0;padding:12px;background:#f2f6f8;border-radius:12px}
   .nsim input[type=range],.nsim select{display:block;width:100%}.nsim audio{width:100%}.nsim h3{font-weight:700;font-size:18px;margin:18px 0 6px}
   .nsim .consent{display:flex;gap:10px;align-items:flex-start;margin:12px 0}.nsim .consent input{width:20px;height:20px;flex:none;margin-top:3px}.nsim button:disabled{opacity:.5;cursor:default}
  `}</style>
 </main>;
}
