"use client";
import {useState} from "react";
import type {FinanceReport} from "@/lib/finance-report";

type Patient=FinanceReport["patients"][number];
type Point=FinanceReport["timeline"][number];
type Metric="owed"|"collected"|"produced";
const clp=(n:number|null)=>n===null?"—":new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP"}).format(n);
const compact=(n:number)=>new Intl.NumberFormat("es-CL",{notation:"compact",maximumFractionDigits:1}).format(n);
const shell="rounded-2xl border border-[#e7e4ec] bg-white p-4 min-w-0";
const metricLabels={owed:"Deuda actual",collected:"Recaudación",produced:"Producción"};
function Kpi({name,value,note,color="#594775"}:{name:string;value:number|null;note?:string;color?:string}){
  return <div className={shell+" space-y-1"} style={{borderTop:"3px solid "+color}}><p className="text-xs font-medium text-[#646072]">{name}</p><p className="text-xl sm:text-2xl font-semibold tabular-nums break-words" style={{color}}>{clp(value)}</p>{note&&<p className="text-xs text-[#646072]">{note}</p>}</div>;
}
function Timeline({report,points,title}:{report:FinanceReport;points:Point[];title:string}){
  const [active,setActive]=useState<string|null>(null);
  const byDay=new Map(points.map(p=>[p.day,p]));
  const rows=report.timeline.map(p=>byDay.get(p.day)??{day:p.day,produced:0,collected:0});
  const max=Math.max(1,...rows.flatMap(p=>[p.produced,p.collected]));
  const selected=rows.find(p=>p.day===active)??[...rows].reverse().find(p=>p.produced||p.collected)??rows[rows.length-1];
  const dateLabel=(day:string)=>report.granularity==="month"?new Intl.DateTimeFormat("es-CL",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(day+"T00:00:00Z")):day.slice(8,10)+"/"+day.slice(5,7);
  return <div className={shell} data-testid="finance-timeline">
    <h3 className="font-semibold">{title}</h3>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#646072] mt-2"><span><span className="inline-block rounded-sm w-2.5 h-2.5 bg-[#594775] mr-1"/>Producción</span><span><span className="inline-block rounded-sm w-2.5 h-2.5 bg-[#087f78] mr-1"/>Recaudación</span><span>{report.granularity==="month"?"Por mes":report.granularity==="week"?"Cada 7 días":"Por día"}</span></div>
    <div className="flex gap-2 mt-5">
      <div className="flex flex-col justify-between text-[10px] text-[#646072] tabular-nums h-36 shrink-0 text-right" aria-hidden="true"><span>{compact(max)}</span><span>{compact(max/2)}</span><span>0</span></div>
      <div className="min-w-0 flex-1">
        <div className="relative h-36 border-b border-[#d9d3e1]"><div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between pointer-events-none"><div className="border-t border-[#eeeaf1]"/><div className="border-t border-[#eeeaf1]"/><div/></div>
          <div className="relative flex h-full items-end gap-[2px]">{rows.map(p=><button type="button" key={p.day} aria-label={dateLabel(p.day)+": producción "+clp(p.produced)+", recaudación "+clp(p.collected)} aria-pressed={selected?.day===p.day} onClick={()=>setActive(p.day)} className={"h-full flex-1 min-w-0 flex gap-px items-end justify-center rounded-t-sm focus-visible:outline focus-visible:outline-[#594775] "+(selected?.day===p.day?"bg-[#5947750d]":"hover:bg-[#5947750d]")}><span className="w-[42%] max-w-7 bg-[#594775] rounded-t-sm" style={{height:(p.produced/max*100)+"%",minHeight:p.produced?2:0}}/><span className="w-[42%] max-w-7 bg-[#087f78] rounded-t-sm" style={{height:(p.collected/max*100)+"%",minHeight:p.collected?2:0}}/></button>)}</div>
        </div>
        <div className="flex justify-between text-[10px] text-[#646072] pt-1">{rows.length>0&&<span>{dateLabel(rows[0].day)}</span>}{rows.length>2&&<span>{dateLabel(rows[Math.floor(rows.length/2)].day)}</span>}{rows.length>1&&<span>{dateLabel(rows[rows.length-1].day)}</span>}</div>
      </div>
    </div>
    {selected&&<div className="mt-3 rounded-lg bg-[#f7f6fa] px-3 py-2 text-xs flex flex-wrap gap-x-4 gap-y-1"><strong>{report.granularity==="week"?"Desde ":""}{dateLabel(selected.day)}</strong><span>Producción <b>{clp(selected.produced)}</b></span><span>Recaudación <b>{clp(selected.collected)}</b></span></div>}
    {!rows.some(p=>p.produced||p.collected)&&<p className="text-sm text-[#646072] mt-2">Sin producción ni pagos en este período.</p>}
  </div>;
}
function Ranking({patients,onSelect}:{patients:Patient[];onSelect:(id:number)=>void}){
  const [metric,setMetric]=useState<Metric>("owed");
  const rows=[...patients].filter(p=>p[metric]>0).sort((a,b)=>b[metric]-a[metric]).slice(0,6);
  const max=rows[0]?.[metric]||1;
  const color=metric==="owed"?"#b45336":metric==="collected"?"#087f78":"#594775";
  return <div className={shell}><h3 className="font-semibold">Pacientes · {metricLabels[metric].toLowerCase()}</h3><div className="flex flex-wrap gap-1 my-3">{(Object.keys(metricLabels) as Metric[]).map(m=><button key={m} aria-pressed={metric===m} onClick={()=>setMetric(m)} className={"rounded-lg px-2 py-1.5 text-xs font-medium "+(metric===m?"bg-[#594775] text-white":"bg-[#f4f1f7] text-[#594775]")}>{metricLabels[m]}</button>)}</div>
    {rows.map(p=><button key={p.patientId} onClick={()=>onSelect(p.patientId)} aria-label={"Ver gráfico de "+p.name} className="block text-left w-full py-2 rounded-lg hover:bg-[#f7f6fa]"><div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm"><span className="min-w-0 break-words">{p.name}</span><strong className="tabular-nums">{clp(p[metric])}</strong></div><div className="h-2.5 bg-[#f1edf2] rounded-full mt-1 overflow-hidden"><div className="h-full rounded-full" style={{width:p[metric]/max*100+"%",backgroundColor:color}}/></div></button>)}
    {!rows.length&&<p className="text-sm text-[#646072]">No hay valores registrados.</p>}
    <p className="text-xs text-[#646072] mt-3">Hasta 6 pacientes con mayor monto. Toca un nombre para ver su gráfico.</p>
  </div>;
}
function Breakdown({title,rows,color}:{title:string;rows:{name:string;amount:number}[];color:string}){
  const max=Math.max(1,...rows.map(r=>r.amount));
  return <div className={shell}><h3 className="font-semibold mb-2">{title}</h3>{[...rows].sort((a,b)=>b.amount-a.amount).slice(0,6).map(r=><div key={r.name} className="py-2"><div className="flex flex-wrap justify-between gap-x-2 text-sm"><span className="break-words min-w-0">{r.name.replaceAll("_"," ")}</span><span className="font-medium tabular-nums">{clp(r.amount)}</span></div><div className="h-2 bg-[#f1edf2] rounded-full mt-1"><div className="h-full rounded-full" style={{width:r.amount/max*100+"%",backgroundColor:color}}/></div></div>)}{!rows.length&&<p className="text-sm text-[#646072]">Sin datos en el período.</p>}</div>;
}
export function FinanceDashboard({report,onSelect,onAlerts}:{report:FinanceReport;onSelect:(id:number)=>void;onAlerts:()=>void}){
  const s=report.summary;
  return <div className="space-y-3">
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
      <Kpi name="Producción realizada" value={s.produced} note="En el período"/><Kpi name="Recaudación" value={s.collected} note={s.paymentsCount+" pagos"} color="#087f78"/><Kpi name="Cartera actual" value={s.totalOwed} note={s.debtorCount+" pacientes"} color="#b45336"/>
      <Kpi name="Anticipos actuales" value={s.advance} color="#087f78"/>{s.expenses!==null&&<><Kpi name="Gastos de caja" value={s.expenses} color="#b45336"/><Kpi name="Saldo registrado" value={s.netRecorded} note="No es utilidad contable"/></>}
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3"><Timeline report={report} points={report.timeline} title="Producción vs. recaudación"/><Ranking patients={report.patients} onSelect={onSelect}/></div>
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3"><Breakdown title="Recaudación por medio de pago" rows={report.methods} color="#087f78"/><Breakdown title="Principales prestaciones realizadas" rows={report.services} color="#594775"/></div>
    <button className="w-full rounded-xl bg-[#fff4e8] p-3 text-left text-[#854322] font-medium flex flex-wrap justify-between gap-2" onClick={onAlerts}><span>{s.alertsCount} observaciones de auditoría</span><span>Revisar →</span></button>
    <p className="text-xs text-[#646072]">Cartera y anticipos al momento de consulta, sin filtro de fechas. {s.undefinedValues>0&&"Hay planes sin precio definido; los importes pueden aumentar. "}Los gastos fuera de caja no están incluidos.</p>
  </div>;
}
export function PatientFinanceDashboard({report,patientId,onSelect,onOpenPatient}:{report:FinanceReport;patientId:number|null;onSelect:(id:number)=>void;onOpenPatient:(id:number)=>void}){
  const [query,setQuery]=useState("");
  const patients=report.patients;
  const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const filtered=patients.filter(p=>norm(p.name).includes(norm(query.trim())));
  const selected=patients.find(p=>p.patientId===patientId)??patients[0];
  return <div className="space-y-3">
    <div className={shell+" space-y-2"}><h3 className="font-semibold">Finanzas por paciente</h3><input className="w-full rounded-lg border border-[#e6dcd3] bg-white p-2 text-base" aria-label="Buscar paciente" placeholder="Buscar por nombre" value={query} onChange={e=>setQuery(e.target.value)}/><label className="block text-xs text-[#646072]">Seleccionar paciente<select aria-label="Seleccionar paciente" className="w-full rounded-lg border border-[#e6dcd3] bg-white p-2 text-base text-[#29243a]" value={filtered.some(p=>p.patientId===selected?.patientId)?selected?.patientId??"":""} onChange={e=>{if(e.target.value)onSelect(Number(e.target.value));}}><option value="">Selecciona un paciente</option>{filtered.map(p=><option key={p.patientId} value={p.patientId}>{p.name}</option>)}</select></label>{!filtered.length&&<p className="text-sm text-[#646072]">Sin pacientes que coincidan.</p>}</div>
    {selected&&<><div className="flex flex-wrap justify-between items-center gap-2"><h3 className="text-lg font-semibold break-words" data-testid="finance-patient-name">{selected.name}</h3><button className="rounded-lg border border-[#594775] text-[#594775] px-3 py-2 text-sm" onClick={()=>onOpenPatient(selected.patientId)}>Abrir ficha</button></div><div className="grid grid-cols-2 lg:grid-cols-4 gap-2"><Kpi name="Deuda actual" value={selected.owed} color="#b45336"/><Kpi name="Anticipo actual" value={selected.advance} color="#087f78"/><Kpi name="Producción del período" value={selected.produced}/><Kpi name="Recaudación del período" value={selected.collected} color="#087f78"/></div><Timeline key={selected.patientId} report={report} points={selected.timeline} title="Historial financiero del paciente"/><p className="text-xs text-[#646072]">Deuda y anticipos actuales por plan, sin compensarlos. Producción y pagos corresponden al período elegido.</p></>}
    {!selected&&<p className="text-sm text-[#646072]">Sin pacientes con actividad financiera registrada.</p>}
  </div>;
}
