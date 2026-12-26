"use client";
import {useEffect,useState} from "react";
import {engineLabels,preventiveBytes,warningBytes,type EngineRow} from "../lib/niza-engine-health";

const devices={pc:"PC",android:"Android",ios:"iPhone / iPad"};
const date=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"});
export function EngineHealth(){
  const [rows,setRows]=useState<EngineRow[]>([]);
  const [status,setStatus]=useState("Consultando motores…");
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      try{
        const res=await fetch("/api/live/engine-health",{cache:"no-store",signal:controller.signal});
        if(!res.ok)throw Error();
        const data=await res.json();
        if(!Array.isArray(data))throw Error();
        setRows(data);
        setStatus(data.length?"":"Sin actualizaciones de motor registradas.");
      }catch{setStatus("No se pudo actualizar el estado de los motores.");}
      finally{if(!controller.signal.aborted)timer=setTimeout(refresh,60000);}
    }
    void refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[]);
  const alerts=rows.filter(r=>r.failures||r.peak>=warningBytes).length;
  return <details style={{padding:"12px 0",overflowWrap:"anywhere"}}>
    <summary style={{cursor:"pointer",fontWeight:700}}>Motores de Niza · últimas 24 h{alerts?" · "+alerts+" por revisar":""}</summary>
    <p className="nd-meta">El inicio mide el catálogo y las instrucciones enviados al proveedor y su respuesta HTTP. Los cambios de motor miden el mensaje de voz y su confirmación. Cada parte de una carga dividida cuenta como un intento. Aviso desde el 90 % de la referencia interna de 232 kB. Actualización cada minuto.</p>
    {status&&<p role="status">{status}</p>}
    {rows.map(r=><details key={r.engine+r.platform+r.build} style={{padding:"8px 0",borderTop:"1px solid #ddd"}}>
      <summary style={{cursor:"pointer"}}><strong>{engineLabels[r.engine]} · {devices[r.platform]}</strong>
        {" · "+(r.loads-r.failures)+"/"+r.loads+" confirmados · "+(r.peak/1000).toFixed(1)+" kB"}
        {r.failures>0&&<b> · Con fallos</b>}
        {r.peak>=warningBytes&&<b>{r.peak>=preventiveBytes?" · Referencia alcanzada":" · Cerca de la referencia"}</b>}
        <div className="nd-meta">Versión {r.build?date.format(r.build):"sin identificar"} · Último intento {date.format(r.last)}</div>
      </summary>
      <p>Máximo de {r.maxTools} herramientas · {r.peak.toLocaleString("es-CL")} bytes como máximo · {r.avgMs} ms en promedio · {r.maxMs} ms de espera máxima</p>
      <p>Sin respuesta {r.timeouts} · Rechazos {r.rejected} · Tamaño excesivo {r.sizeErrors} · Incompletos {r.incomplete} · Fallos de transporte {r.transport}</p>
      <p>Partes de cargas divididas {r.splits} · Recuperaciones confirmadas {r.recoveries}</p>
    </details>)}
  </details>;
}
