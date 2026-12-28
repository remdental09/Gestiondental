"use client";

import {useEffect,useRef,useState} from "react";
import {audioRetention,compareIncident,readRecording,type Entry,type Recording} from "@/lib/niza-audio-incident";
import {incidentEndpoint,pendingConsent,setConsent,voiceLock,type Grant} from "@/lib/niza-audio-capture";
import {actions,states,type Verdict} from "@/lib/niza-conversation";
import {incident} from "@/lib/niza-incident";
import {operationStages,platforms,results,signals,tools} from "@/lib/niza-operations";
import {traceCodeLabels} from "@/lib/live-diagnostic-trace";

const time=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const button="min-h-11 rounded-xl border border-[#d9d5e4] bg-white px-3 py-2 text-sm font-semibold text-[#473a6d] disabled:opacity-50";
async function request(action:string,params:object,signal:AbortSignal){
  const response=await fetch(incidentEndpoint+action,{method:"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal,
    body:JSON.stringify(params),headers:{"Content-Type":"application/json"}});
  if(!response.ok)throw Error();
  return response;
}
function Audio({clip,label}:{clip?:Blob;label:string}){
  const [url,setUrl]=useState("");
  useEffect(()=>{
    if(!clip)return;
    const src=URL.createObjectURL(clip);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[clip]);
  return <div className="space-y-1"><strong>{label}</strong>
    {url?<audio className="block w-full min-w-0" aria-label={label} controls controlsList="nodownload" preload="none" src={url}/>:<p>Sin audio asociado.</p>}
  </div>;
}

function Compare({record,scope,onFlow,remote}:{remote:boolean;record:Recording;scope:string;onFlow?:(id:string)=>void}){
  const {info,clips}=record,e=info.event;
  const [reference,setReference]=useState(info.reference);
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const abort=useRef<AbortController|null>(null);
  useEffect(()=>()=>abort.current?.abort(),[]);
  const [reading,setReading]=useState<Verdict>();
  const [notice,setNotice]=useState("");
  async function compareLive(){
    if(busy||!window.confirm("¿Autorizas enviar este audio y la pregunta transcrita, si existe, a OpenAI para una nueva lectura? Puede contener información clínica y consume API de pago."))return;
    const controller=new AbortController();abort.current=controller;
    setBusy(true);setReading(undefined);setNotice("");
    try{
      const res=await request(remote?"compare-live&developer=2":"compare-live",{scope,id:e.id,at:e.at,consent:true},controller.signal);
      const result:Verdict=await res.json();
      if(!controller.signal.aborted)setReading(result);
    }catch{if(!controller.signal.aborted)setNotice("Sin resultado. Comprueba el acceso y la cuota. Máximo una comparación por minuto.");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  async function transcribe(){
    const clip=clips.reply??clips.order;
    if(!clip||busy)return;
    const controller=new AbortController();abort.current=controller;
    setBusy(true);setFailed(false);
    try{
      const form=new FormData();
      form.set("audio",clip,"tramo.wav");form.set("purpose","niza_comparison");form.set("scope",scope);
      form.set("durationMs",String(Math.ceil((clip.size-44)/32)));
      const r=await fetch("/api/audio-transcription",{method:"POST",body:form,cache:"no-store",redirect:"error",signal:controller.signal});
      if(!r.ok)throw Error();
      const data=await r.json() as {text?:string};
      if(typeof data?.text!=="string"||!data.text.trim())throw Error();
      setReference(data.text.slice(0,4000));
    }catch{if(!controller.signal.aborted)setFailed(true);}finally{setBusy(false);}
  }
  const {summary,where}=compareIncident(info,reference),detail=incident(e);
  return <article className="min-w-0 space-y-3 rounded-xl bg-white p-3 [overflow-wrap:anywhere]" data-testid="voice-comparison">
    <p className="text-xs">{time.format(e.at)} · {platforms[e.platform]} · {info.model||"Modelo sin informar"} · {e.id.slice(0,8)}</p>
    <Audio clip={clips.order} label="Tu orden"/>
    {clips.reply&&<>
      {info.origin&&<p><b>Orden según Live</b> · {info.origin}</p>}
      <Audio clip={clips.question} label="Pregunta de Niza"/>
      {info.offer&&<p><b>Pregunta propuesta</b> · {info.offer}</p>}
      {info.question&&<p><b>Salida transcrita de Niza</b> · {info.question}</p>}
      <Audio clip={clips.reply} label="Tu respuesta"/>
    </>}
    <p><b>{clips.reply?"Respuesta":"Orden"} según Live</b> · {info.final?"Final":"Sin final nativo"}</p>
    <p className="rounded-lg bg-[#f5f3fa] p-2">{info.live||"Sin palabras recibidas"}</p>
    <p><b>Segunda transcripción</b> · {info.reference?"Recuperación del mismo turno":"Solo para esta revisión"}</p>
    {reference?<p className="rounded-lg bg-[#f5f3fa] p-2">{reference}</p>:<>
      <p>Al comparar, envías {clips.reply?"tu respuesta":"la orden"} al transcriptor de OpenAI. Consume cuota de dictado. El texto nuevo se descarta al cerrar.</p>
      <button type="button" className={button} disabled={busy} onClick={e=>{if(e.isTrusted)void transcribe();}}>{busy?"Transcribiendo…":"Comparar con otra transcripción"}</button>
      {failed&&<p role="alert">No se pudo transcribir. El audio sigue disponible.</p>}
    </>}
    <p role="status">{summary}</p>
    <p>GPT Live 1.2 puede volver a clasificar la {clips.reply?"respuesta":"orden"} original como guardado, envío o negativa. No ejecuta acciones ni demuestra que se corrigió el incidente.</p>
    <button type="button" className={button} disabled={busy} onClick={e=>{if(e.isTrusted)void compareLive();}}>Revisar este audio con GPT Live 1.2</button>
    {reading&&<p role="status">{states[reading.state]} {reading.heard&&actions[reading.heard]}</p>}
    {notice&&<p role="alert">{notice}</p>}
    <section>
      <b>Estado al recibir la operación · {e.id.slice(0,8)}</b>
      {info.state?<div style={{overflowWrap:"anywhere"}}>
        <p>Sesión {info.state.session.slice(0,8)} · Turno {info.state.turn} · {info.state.section} {info.state.tab}</p>
        <p>{info.state.target==="match"?"Ficha explícita coincidente · "+info.state.patientId+" "+(info.state.patient??""):
          info.state.target==="different"?"La ficha visible y el destino eran diferentes.":"Sin destino explícito verificable."}</p>
        {(["kind","operation","draftId","reviewId","revision"] as const).map(k=>info.state?.[k]&&<p key={k}>{{kind:"Documento",operation:"Operación",draftId:"Borrador",reviewId:"Propuesta",revision:"Revisión"}[k]} · {info.state[k]}</p>)}
      </div>:<p>Sin estado de ficha vinculado a esta grabación.</p>}
    </section>
    <div className="space-y-1 rounded-lg bg-amber-50 p-3">
      <b>{tools[e.tool][1]} · {results[e.result]}</b>
      {!!detail?.calls.length&&<p>Acciones solicitadas · {detail.calls.map(([tool,n])=>tools[tool][1]+(n>1?" × "+n:"")).join(", ")}</p>}
      <p>{detail?.area||"Etapa sin determinar"} · {detail?.step||detail?.evidence||signals[e.signal]}</p>
      <p>{where}</p>
    </div>
    <details><summary className="cursor-pointer font-semibold">Etapas de SpeakDent · {(e.ms/1000).toLocaleString("es-CL")} s</summary>
      {e.points.map((p,i)=><p key={i}>{operationStages[p.stage]} · {traceCodeLabels[p.code]} · {p.ms} ms</p>)}
      {!e.points.length&&<p>Sin etapas registradas.</p>}
    </details>
    {onFlow&&<button type="button" className={button} onClick={()=>onFlow(e.flow)}>Ver recorrido · {e.flow.slice(0,8)}</button>}
    <p className="text-xs">Eliminación automática el {time.format(e.at+audioRetention)} · Hora de Chile</p>
  </article>;
}

export function NizaVoiceIncidents({onFlow,active=false,eventId}:{eventId?:string;onFlow?:(id:string)=>void;active?:boolean}){
  const [remote,setRemote]=useState(false),[canReview,setCanReview]=useState(false),[shared,setShared]=useState(false);
  const [scope,setScope]=useState(""),[list,setList]=useState<Entry[]>([]);
  const [grant,setGrant]=useState<Grant>(),[agreed,setAgreed]=useState(false);
  const [record,setRecord]=useState<Recording>(),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const current=useRef<AbortController|null>(null);
  const unlock=useRef<(()=>void)|undefined>(undefined);
  const panel=useRef<HTMLDetailsElement>(null);
  function close(){
    current.current?.abort();unlock.current?.();unlock.current=undefined;
    setRecord(undefined);setBusy(false);setMessage("");setAgreed(false);
  }
  useEffect(()=>{
    const hidden=()=>{if(panel.current)panel.current.open=false;close();};
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("pagehide",hidden);
    return ()=>{document.removeEventListener("visibilitychange",hidden);window.removeEventListener("pagehide",hidden);close();};
  },[]);
  useEffect(()=>{
    if(!record)return;
    const timeout=setTimeout(close,Math.max(0,record.info.event.at+audioRetention-Date.now()));
    return ()=>clearTimeout(timeout);
  },[record]);
  useEffect(()=>{
    if(active)setGrant(undefined);
    else if(grant){
      const timer=setTimeout(()=>setGrant(undefined),Math.max(0,grant.until-Date.now()));
      return ()=>clearTimeout(timer);
    }
  },[active,grant]);
  async function run(action:"arm"|"list"|"open"|"delete",entry?:Entry,other=remote){
    if(action==="arm"&&(!agreed||active||!scope))return;
    close();setBusy(true);
    const controller=new AbortController(),signal=controller.signal;
    current.current=controller;
    try{
      if(action==="list"){setList([]);setScope("");}
      if(action==="open"){
        const release=await voiceLock("exclusive");
        if(signal.aborted){release?.();return;}
        if(!release){setMessage("Termina la conversación de Niza en todas las pestañas. Para escuchar se necesita un navegador con bloqueo de audio entre pestañas.");return;}
        unlock.current=release;
      }
      const r=await request(action+(other?"&developer=2":""),{scope,...entry,consent:action==="arm"},signal);
      if(action==="open"){
        const item=readRecording(new Uint8Array(await r.arrayBuffer()));
        if(!item||item.info.event.id!==entry?.id||item.info.event.at!==entry.at)throw Error();
        if(!signal.aborted)setRecord(item);
        return;
      }
      const data=await r.json() as Grant&{entries:Entry[];canReview?:boolean;shared?:boolean};
      if(signal.aborted)return;
      if(action==="arm"){
        if(data.scope!==scope||!data.grant)throw Error();
        setConsent(data);setGrant(data);
      }else if(action==="list"){
        setCanReview(!!data.canReview);setShared(!!data.shared);
        setList(eventId?data.entries.filter(e=>e.id===eventId):data.entries);setScope(data.scope);setGrant(pendingConsent(data.scope));
      }else{
        setList(prev=>prev.filter(e=>e.id!==entry?.id));setMessage("Audio y textos eliminados.");
      }
    }catch{
      if(!signal.aborted){close();setMessage("No se pudo completar la solicitud. Actualiza la lista y verifica tu sesión.");}
    }finally{if(!signal.aborted)setBusy(false);}
  }
  return <details ref={panel} onToggle={e=>{if(e.currentTarget.open)void run("list");else close();}}
    className="min-w-0 rounded-xl border border-[#dad5e4] bg-[#faf9fc] p-3 text-sm leading-relaxed text-[#342b4c] print:hidden" data-testid="voice-incidents">
    <summary className="cursor-pointer font-semibold">{eventId?"Audio de esta operación":"Diagnóstico de voz y comprensión"}</summary>
    <div className="mt-3 min-w-0 space-y-3">
      {(canReview||remote)&&<button type="button" className={button} disabled={busy} onClick={()=>{
        setRemote(!remote);void run("list",undefined,!remote);
      }}>{remote?"Volver al desarrollador 1":"Ver desarrollador 2"}</button>}
      {shared&&<p>El desarrollador 1 también puede revisar estos incidentes.</p>}
      {!record&&<p> Se mantienen fragmentos en memoria y solo se guardan ante un atasco. Cada tramo dura hasta 35 segundos. El audio y los textos se cifran y se eliminan a los siete días.</p>}
      {!remote&&!eventId&&!active&&!record&&scope&&(grant?<div>
        <p>Habilitado para la próxima sesión que abras con el botón de voz en esta pestaña, hasta {time.format(grant.until)}. Se detiene al ocultarla.</p>
        <button type="button" className={button} onClick={()=>{setConsent();setGrant(undefined);}}>Desactivar captura</button>
      </div>:<div className="space-y-2">
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 size-5 shrink-0" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>
          Cuento con autorización para conservar durante siete días la orden, la pregunta, la respuesta y los datos de terceros que puedan oírse, junto con la referencia de la ficha coincidente, la propuesta y su revisión.</label>
        <button type="button" className={button} disabled={!agreed||busy} onClick={e=>{if(e.isTrusted)void run("arm");}}>Activar para una sesión · 30 min</button>
      </div>)}
      <div className="flex flex-wrap items-center justify-between gap-2"><b>{remote?"Incidentes del desarrollador 2":"Mis incidentes"} · Hora de Chile</b>
        <button type="button" className={button} disabled={busy} onClick={()=>void run("list")}>Actualizar audios</button></div>
      {(busy||message)&&<p role="status">{busy?"Procesando…":message}</p>}
      {!busy&&scope&&!list.length&&<p>{eventId?"Sin grabación disponible para este evento.":"Aún no hay audios disponibles."}</p>}
      {record&&<><button type="button" className={button} onClick={close}>Cerrar revisión</button>
        <Compare remote={remote} record={record} scope={scope} onFlow={onFlow&&((id)=>{close();onFlow(id);if(panel.current)panel.current.open=false;})}/></>}
      {!record&&list.map(entry=><div className="flex flex-wrap items-center gap-2 border-t border-[#dad5e4] pt-2" key={entry.id}>
        <button type="button" disabled={busy} className={button} onClick={()=>void run("open",entry)}>Revisar · {time.format(entry.at)} · {entry.id.slice(0,8)}</button>
        {!remote&&<button type="button" className="min-h-11 text-sm text-red-800 underline" disabled={busy} onClick={e=>{if(e.isTrusted&&window.confirm("¿Eliminar este audio y sus textos de diagnóstico?"))void run("delete",entry);}}>Eliminar</button>}
      </div>)}
    </div>
  </details>;
}
