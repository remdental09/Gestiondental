"use client";
import {useEffect,useState} from "react";
import {pilotKey,pilotMode,setPilot,type Pilot,type SideStage} from "@/lib/niza-sideband";

export function SidebandPilot({inspect}:{inspect:(stage:SideStage)=>void}){
  const [mode,setMode]=useState<Pilot>("off");
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const sync=()=>setMode(pilotMode());
    sync();
    const watch=setInterval(sync,5000);
    window.addEventListener("storage",sync);
    window.addEventListener(pilotKey,sync);
    return ()=>{clearInterval(watch);window.removeEventListener("storage",sync);window.removeEventListener(pilotKey,sync);};
  },[]);
  return <details className="nd-cause">
    <summary>Sideband · {mode==="off"?"Sin nuevas sesiones":mode==="observe"?"Observación seleccionada":"Recuperación seleccionada"}</summary>
    <p>En tu espacio personal de desarrollador, inicia GPT-Live 1.2 dentro de 30 minutos. El piloto acompaña la sesión hasta el cierre. Cambia de modo antes de iniciar otra sesión.</p>
    <p>El servidor recibe una copia del audio y de los eventos de voz. Solo se registran señales técnicas. La recuperación devuelve una vez el comprobante verificado de una evolución o presupuesto si falló el envío habitual.</p>
    <label>Modo de prueba <select value={mode} onChange={e=>{
      try{setPilot(e.target.value as Pilot);setFailed(false);}catch{setFailed(true);}
    }}>
      <option value="off">Desactivado</option>
      <option value="observe">Solo observar</option>
      <option value="recover">Observar y recuperar comprobantes</option>
    </select></label>
    {failed&&<p role="alert">No se pudo cambiar el modo. Cierra la sesión de voz para detener la prueba.</p>}
    <button type="button" onClick={()=>{try{setPilot("off");setFailed(false);}catch{setFailed(true);}}}>Desconectar piloto ahora</button>
    <p className="nd-meta">Filtra los registros por señal. Una respuesta iniciada no acredita que haya sonado en el dispositivo.</p>
    <div className="nd-line nd-shortcuts">
      <button type="button" onClick={()=>inspect("side_connected")}>Conexiones</button>
      <button type="button" onClick={()=>inspect("side_missing")}>Llamadas sin pareja</button>
      <button type="button" onClick={()=>inspect("side_unavailable")}>Sin envío habitual</button>
      <button type="button" onClick={()=>inspect("side_sent")}>Envíos de respaldo</button>
      <button type="button" onClick={()=>inspect("side_response")}>Respuesta posterior</button>
      <button type="button" onClick={()=>inspect("side_uncertain")}>Retornos inciertos</button>
    </div>
  </details>;
}
