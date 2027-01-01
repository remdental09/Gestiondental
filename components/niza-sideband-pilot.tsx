"use client";
import {useCallback,useEffect,useState} from "react";
import {pilotKey,pilotMode,setPilot,type Pilot,type SideStage,type WatchReport} from "@/lib/niza-sideband";
import {platforms} from "@/lib/niza-operations";

const stamp=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const url="/api/live/sideband-watch";

export function SidebandPilot({inspect}:{inspect:(stage:SideStage)=>void}){
  // Observar vive en la cuenta. Recuperar es una prueba de 30 minutos en este navegador.
  const [on,setOn]=useState<boolean|null>(null);
  const [recovering,setRecovering]=useState(false);
  const [report,setReport]=useState<WatchReport|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState("");
  const read=useCallback(async(signal?:AbortSignal)=>{
    try{
      const res=await fetch(url,{cache:"no-store",signal});
      if(!res.ok)throw new Error();
      const data=await res.json() as {on:boolean;report:WatchReport};
      setOn(data.on);setReport(data.report);setFailed("");
    }catch{if(!signal?.aborted)setFailed("No se pudo leer el estado del Sideband. Pulsa «Comprobar».");}
  },[]);
  useEffect(()=>{
    const control=new AbortController();
    const sync=()=>setRecovering(pilotMode()==="recover");
    sync();void read(control.signal);
    const watch=setInterval(sync,5000);
    window.addEventListener("storage",sync);
    window.addEventListener(pilotKey,sync);
    return ()=>{control.abort();clearInterval(watch);window.removeEventListener("storage",sync);window.removeEventListener(pilotKey,sync);};
  },[read]);
  const choose=async(next:Pilot)=>{
    setFailed("");
    // Primero en este navegador: apagar corta la sesión en curso aunque falle la red.
    try{setPilot(next);}catch{if(next==="recover")return setFailed("Este navegador no permite la prueba de recuperación.");}
    if(next==="recover")return;
    setBusy(true);
    try{
      const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({on:next==="observe"})});
      const data=res.ok?await res.json() as {on:boolean}:null;
      if(!data||data.on!==(next==="observe"))throw new Error();
      setOn(data.on);
    }catch{setFailed("No se guardó el cambio en tu cuenta. Vuelve a intentarlo.");}
    finally{setBusy(false);}
  };
  const mode:Pilot=recovering?"recover":on?"observe":"off";
  return <details className="nd-cause">
    <summary>Sideband · {recovering?"Recuperación por 30 minutos":on===null?failed?"Estado sin leer":"Leyendo…":on?"Observación activada":"Desactivado"}</summary>
    <p>«Solo observar» queda activado en tu cuenta, en todos tus equipos, hasta que lo cambies. Empieza con la próxima conversación de voz con GPT-Live 1.2 en tu espacio personal. No funciona en modo silencioso.</p>
    <p>El servidor recibe una copia del audio y de los eventos de voz, los descarta y registra señales técnicas. La recuperación dura 30 minutos en este navegador y devuelve una vez el comprobante verificado de una evolución o presupuesto si falló el envío habitual.</p>
    <label>Modo <select value={mode} disabled={busy||on===null} onChange={e=>void choose(e.target.value as Pilot)}>
      <option value="off">Desactivado</option>
      <option value="observe">Solo observar</option>
      <option value="recover">Observar y recuperar comprobantes</option>
    </select></label>
    {failed&&<p role="alert">{failed}</p>}
    {report&&<p role="status">{report.last?<>Última conexión: {stamp.format(report.last.at)} · {platforms[report.last.platform]}. En 30 días: {report.connected} conexiones, {report.lost} interrumpidas, {report.missing} llamadas sin pareja y {report.finals} con aviso de frase terminada.</>:"Todavía no se ha conectado en ninguna conversación."}</p>}
    <div className="nd-line nd-shortcuts">
      <button type="button" onClick={()=>void read()}>Comprobar</button>
      <button type="button" onClick={()=>void choose("off")}>Desconectar ahora</button>
    </div>
    <p className="nd-meta">Filtra los registros por señal. Sin registros en llamadas sin pareja, envíos o retornos significa que no hubo fallas de ese tipo.</p>
    <div className="nd-line nd-shortcuts">
      <button type="button" onClick={()=>inspect("side_connected")}>Conexiones</button>
      <button type="button" onClick={()=>inspect("side_lost")}>Interrumpidas</button>
      <button type="button" onClick={()=>inspect("side_missing")}>Llamadas sin pareja</button>
      <button type="button" onClick={()=>inspect("side_unavailable")}>Sin envío habitual</button>
      <button type="button" onClick={()=>inspect("side_sent")}>Envíos de respaldo</button>
      <button type="button" onClick={()=>inspect("side_response")}>Respuesta posterior</button>
      <button type="button" onClick={()=>inspect("side_uncertain")}>Retornos inciertos</button>
    </div>
  </details>;
}
