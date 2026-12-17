"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { addDays, isIsoDay, weekdayOf, type AgendaBlock } from "@/lib/agenda-box";

type Repeat = AgendaBlock["repeat"];
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const label = (day: string) => isIsoDay(day) ? day.split("-").reverse().join("-") : "";
export function AgendaBlockPeriod({ day, until, repeat, onChange }: { day:string; until:string; repeat:Repeat; onChange:(day:string,until:string,repeat:Repeat)=>void }) {
  const [month,setMonth] = useState(() => (day || today()).slice(0,7));
  const [pickingEnd,setPickingEnd] = useState(false);
  const first = month+"-01";
  const firstCell = addDays(first,-((weekdayOf(first)+6)%7));
  const moveMonth = (delta:number) => {const d=new Date(first+"T12:00:00Z"); d.setUTCMonth(d.getUTCMonth()+delta);setMonth(d.toISOString().slice(0,7));};
  const range = repeat !== "none";
  const end = range && isIsoDay(until) && until>=day ? until : day;
  const count = isIsoDay(day)&&isIsoDay(end) ? Math.round((Date.parse(end)-Date.parse(day))/86400000)+1 : 0;
  const pick = (value:string) => {
    if (!range) {onChange(value,value,"none");return;}
    if (!pickingEnd) {onChange(value,value,repeat);setPickingEnd(true);}
    else {onChange(value<day?value:day,value<day?day:value,repeat);setPickingEnd(false);}
  };
  return <fieldset className="min-w-0 space-y-2 rounded-lg border border-[#e8ded5] p-3" data-testid="agenda-block-period">
    <legend className="px-1 text-sm font-semibold">Fecha o tramo de fechas</legend>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de período">
      {([["none","Un día"],["daily","Tramo de fechas"],["weekly","Cada semana"]] as const).map(([value,text])=><button key={value} type="button" aria-pressed={repeat===value} className={"min-h-10 rounded-lg border px-3 text-sm font-medium "+(repeat===value?"border-[#594775] bg-[#594775] text-white":"border-[#e8ded5] bg-white")} onClick={()=>{onChange(day,value==="none"?day:end,value);setPickingEnd(false);}}>{text}</button>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium">{range?"Desde el día":"Fecha"}<Input type="date" min={today()} value={day} onChange={e=>{const d=e.target.value;if(isIsoDay(d))setMonth(d.slice(0,7));onChange(d,range&&until>=d?until:d,repeat);setPickingEnd(false);}}/></label>
      {range&&<label className="space-y-1 text-sm font-medium">Hasta el día (inclusive)<Input type="date" min={day} max={isIsoDay(day)?addDays(day,366):undefined} value={until} onChange={e=>{onChange(day,e.target.value,repeat);setPickingEnd(false);}}/></label>}
    </div>
    <div className="flex flex-wrap gap-2">{[7,14,30].map(n=><button key={n} type="button" disabled={!isIsoDay(day)} className="min-h-9 rounded-full border border-[#e8ded5] px-3 text-xs font-semibold text-[#594775]" onClick={()=>{onChange(day,addDays(day,n-1),"daily");setPickingEnd(false);}}>{n===7?"1 semana":n===14?"2 semanas":"30 días"}</button>)}</div>
    <details className="rounded-md border border-[#e8ded5] p-2"><summary className="cursor-pointer text-sm font-semibold text-[#594775]">Seleccionar en calendario</summary>
      <div className="mt-2 flex items-center justify-between"><button type="button" aria-label="Mes anterior" className="min-h-9 min-w-9 rounded border" onClick={()=>moveMonth(-1)}>‹</button><span className="text-sm font-semibold capitalize">{new Date(first+"T12:00:00Z").toLocaleDateString("es-CL",{month:"long",year:"numeric",timeZone:"UTC"})}</span><button type="button" aria-label="Mes siguiente" className="min-h-9 min-w-9 rounded border" onClick={()=>moveMonth(1)}>›</button></div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center text-xs">{["Lu","Ma","Mi","Ju","Vi","Sá","Do"].map(d=><span key={d}>{d}</span>)}{Array.from({length:42},(_,i)=>addDays(firstCell,i)).map(d=><button key={d} type="button" disabled={d<today()} aria-label={label(d)} aria-pressed={d>=day&&d<=end} className={"min-h-9 rounded text-sm disabled:opacity-30 "+(d===day||d===end?"bg-[#594775] text-white":d>day&&d<end?"bg-[#e9e1f0] text-[#4b3b62]":d.slice(0,7)!==month?"text-gray-400":"hover:bg-[#f7f1eb]")} onClick={()=>pick(d)}>{Number(d.slice(8))}</button>)}</div>
      <p className="mt-2 text-xs text-[#646072]">{range?(pickingEnd?"Ahora selecciona la fecha final. Puedes cambiar de mes.":"Selecciona primero el inicio y después el término del tramo."):"Selecciona el día que deseas bloquear."}</p>
    </details>
    <p className="text-xs text-[#646072]">Para vacaciones, elige un tramo: se incluyen ambos extremos y todos los días intermedios. Para medio día, selecciona el horario debajo.</p>
    {count>0&&<p className="text-sm font-semibold text-[#594775]" aria-live="polite">{label(day)}{range?" al "+label(end):""} · {repeat==="weekly"?"Cada semana":count+" "+(count===1?"día":"días")}</p>}
  </fieldset>;
}
