"use client";
import {useState} from "react";
import {periods,type DeveloperVoiceMetrics,type VoicePeriod} from "@/lib/developer-voice-metrics";

function duration(seconds:number){
 const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60);
 return [h?h+" h":"",h||m?m+" min":"",seconds%60+" s"].filter(Boolean).join(" ");
}
const cost=new Intl.NumberFormat("es-CL",{style:"currency",currency:"USD",minimumFractionDigits:3,maximumFractionDigits:3});
const count=(n:number)=>n.toLocaleString("es-CL");
export function DeveloperVoiceMetricsPanel({data}:{data?:DeveloperVoiceMetrics|null}){
 const [period,setPeriod]=useState<VoicePeriod>("month");
 const [query,setQuery]=useState("");
 const t=data?.totals[period];
 const accounts=(data?.accounts??[]).map((a,i)=>({...a,index:i+1,v:a[period]}))
  .filter(a=>(a.name+" "+a.email+(a.developer?" desarrollador":"")).toLowerCase().includes(query.trim().toLowerCase()))
  .sort((a,b)=>b.v.seconds-a.v.seconds||b.v.calls-a.v.calls);
 return <section data-testid="developer-voice-metrics" className="min-w-0 rounded-xl border border-[#dbd2ca] bg-white p-4">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <h3 className="font-semibold">Consumo por usuario</h3>
   <select aria-label="Período de consumo" className="min-h-11 max-w-full rounded-lg border px-3 text-sm" value={period} onChange={e=>setPeriod(e.target.value as VoicePeriod)}>
    {Object.entries(periods).map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select>
  </div>
  {!data||!t?<p role="status">No se pudo consultar el uso por cuenta. Pulsa Actualizar.</p>:<>
   <p className="mt-1 text-xs text-[#6b6a7c]">Todas las cuentas · Hasta el {data.today.split("-").reverse().join("/")} · Hora de Santiago</p>
   <dl className="my-3 grid grid-cols-2 gap-3 rounded-lg bg-[#f8f2ec] p-3 lg:grid-cols-4">
    {Object.entries({"Tiempo de voz facturable":duration(t.seconds),"Sesiones":count(t.sessions),"Costo estimado de voz":cost.format(t.micros/1e6),"Tokens de IA registrados":count(t.input+t.output)}).map(([label,value])=><div key={label} className="min-w-0"><dt className="text-xs">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
   </dl>
   <div className="flex flex-wrap items-center justify-between gap-2">
    <input type="search" placeholder="Buscar por nombre o correo" aria-label="Buscar consumo por usuario" className="min-h-11 w-full min-w-0 rounded-lg border px-3 text-sm sm:w-72" value={query} onChange={e=>setQuery(e.target.value)}/>
    <span className="text-xs">{accounts.length} de {data.accounts.length} cuentas · Mayor uso de voz primero</span>
   </div>
   <div className="mt-3 divide-y">{accounts.map(({name,email,developer,index,v})=>
    <article key={index} className="min-w-0 py-3">
     <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] lg:items-center">
      <div className="min-w-0 break-words text-sm"><strong>{name||email||"Cuenta sin identificar "+index}</strong>
       {developer&&<span className="ml-2 inline-block rounded bg-[#ece8f3] px-2 py-1 text-xs">Desarrollador</span>}
       {name&&email&&<div className="break-all text-xs text-[#6b6a7c]">{email}</div>}
      </div>
      <div className="grid grid-cols-2 gap-2 lg:contents">
       {Object.entries({"Tiempo facturable":duration(v.seconds),"Sesiones":count(v.sessions),"Costo de voz":cost.format(v.micros/1e6),"Tokens de IA":count(v.input+v.output)}).map(([label,value])=><div key={label} className="min-w-0 break-words text-sm"><div className="text-xs text-[#6b6a7c]">{label}</div><strong>{value}</strong></div>)}
      </div>
     </div>
     {v.sessions||v.calls||v.input||v.output?<details className="mt-2 text-xs">
      <summary className="cursor-pointer">Ver desglose</summary>
      <p className="mt-2">Uso activo {duration(v.active)} · Espera {duration(v.standby)} · Solicitudes de IA {count(v.calls)} · Tokens de entrada {count(v.input)} · Salida {count(v.output)}</p>
      {v.measured>0&&<p>Medición en {v.measured} de {v.sessions} sesiones · Voz detectada {duration(v.speech)} · Trabajo sin voz {duration(v.work)} · Silencio {duration(v.quiet)}</p>}
     </details>:<p className="mt-1 text-xs text-[#6b6a7c]">Sin consumo registrado en este período.</p>}
    </article>)}</div>
   {!accounts.length&&<p className="mt-2 text-sm">No hay cuentas que coincidan.</p>}
   <p className="mt-3 text-xs text-[#6b6a7c]">La búsqueda filtra las filas. El total incluye todas las cuentas. El costo de voz es estimado y no incluye el costo de los tokens de IA.</p>
  </>}
 </section>;
}
