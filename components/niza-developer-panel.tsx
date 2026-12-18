"use client";

import { useEffect, useState } from "react";
import { SpeakDentUsageDashboard } from "@/components/speakdent-usage-dashboard";
import { NizaDiagnostics } from "@/components/niza-diagnostics";
import { clearLiveFailures, liveFailuresReport, readLiveFailures, type NizaFailure } from "@/lib/live-failures";
import { formatLiveUsd, LIVE_PERIOD_LABEL, normalizeLiveMinutes, type LiveCreditPeriod } from "@/lib/live-credit";

type Credit = { limitMinutes: number; period: LiveCreditPeriod };
type Summary = { efficiency?:{measured:number;observed:number;speech:number;work:number;quiet:number;unconfirmed:number}|null; canEditCredit: boolean; credit: Credit | null; officialOrganizationCost: {amountUsd:number;currency:string}|null; officialCostConfigured:boolean };

export function NizaDeveloperPanel() {
  const [summary,setSummary]=useState<Summary|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [minutes,setMinutes]=useState("");
  const [period,setPeriod]=useState<LiveCreditPeriod|"">("");
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const [failures,setFailures]=useState<NizaFailure[]>([]);
  const [copied,setCopied]=useState(false);
  async function load() {
    setLoading(true);setError("");setSummary(null);
    try {
      const res=await fetch("/api/live/usage?view=developer",{cache:"no-store",credentials:"same-origin"});
      const data=await res.json() as Summary;
      if(!res.ok||!data.canEditCredit)throw Error("No se pudo verificar el acceso de desarrollador.");
      setSummary(data);setFailures(readLiveFailures());
    }catch(e){setError(e instanceof Error?e.message:"No se pudo cargar el panel.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[]);
  async function save() {
    if(!summary?.canEditCredit||saving)return;
    setSaving(true);setMessage("");
    try{
      const res=await fetch("/api/live/usage",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({minutes:normalizeLiveMinutes(minutes||summary.credit?.limitMinutes),period:period||summary.credit?.period||"mes"})});
      const data=await res.json() as {credit?:Credit;error?:string};
      if(!res.ok||!data.credit)throw Error(data.error||"No se pudo guardar.");
      const credit=data.credit;
      setSummary(s=>s?{...s,credit}:s);setMinutes("");setPeriod("");
      setMessage("Guardado: "+credit.limitMinutes+" min "+LIVE_PERIOD_LABEL[credit.period]+".");
    }catch(e){setMessage(e instanceof Error?e.message:"No se pudo guardar.");}
    finally{setSaving(false);}
  }
  return <section className="space-y-4 rounded-xl border border-[#dbd2ca] bg-[#f8f2ec] p-4 md:p-5" data-testid="niza-developer-panel">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold text-[#2b2540]">Niza · administración técnica</h2><p className="text-sm text-[#6b6a7c]">Uso global, créditos y diagnóstico. Exclusivo del equipo de desarrollo.</p></div><button type="button" onClick={()=>void load()} disabled={loading||saving} className="rounded-lg border border-[#dbd2ca] bg-white px-3 py-2 text-sm">{loading?"Actualizando…":"Actualizar"}</button></div>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {summary?.canEditCredit&&<>
      <div className="rounded-lg border border-[#dbd2ca] bg-white p-4" data-testid="niza-organization-cost">
        <h3 className="font-semibold">Gasto oficial de la organización</h3>
        <p className="mt-1 text-2xl font-semibold">{summary.officialOrganizationCost?formatLiveUsd(summary.officialOrganizationCost.amountUsd,summary.officialOrganizationCost.currency.toUpperCase()):"No disponible"}</p>
        <p className="text-xs text-[#6b6a7c]">{summary.officialOrganizationCost?"Costo reportado para el mes":summary.officialCostConfigured?"No se pudo consultar el costo oficial.":"Falta configurar OPENAI_ADMIN_KEY en el Worker."}</p>
        <p className="mt-2 text-xs text-[#6b6a7c]">Tarifa estimada: US$0,05/min activa y US$0,02/min en espera. Las herramientas y el modelo backend se facturan aparte.</p>
      </div>
      {summary.efficiency&&<div className="rounded-lg border border-[#dbd2ca] bg-white p-4" data-testid="niza-efficiency">
        <h3 className="font-semibold">Eficiencia de voz · todas las cuentas</h3>
        <p className="text-xs text-[#6b6a7c]">Estimaciones por actividad observada, no facturación oficial. {summary.efficiency.measured} sesiones instrumentadas este mes.</p>
        <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
          <div>Voz detectada: {Math.round(summary.efficiency.speech/60*10)/10} min</div>
          <div>Trabajo sin voz: {Math.round(summary.efficiency.work/60*10)/10} min</div>
          <div>Silencio: {Math.round(summary.efficiency.quiet/60*10)/10} min</div>
          <div>Sesiones sin evento final: {summary.efficiency.unconfirmed}</div>
        </div>
      </div>}
      <form className="space-y-2 rounded-lg border border-[#dbd2ca] bg-white p-4" onSubmit={e=>{e.preventDefault();void save();}}>
        <h3 className="font-semibold">Crédito global de Niza</h3>
        <p className="text-xs text-[#6b6a7c]">El límite se aplica a todas las cuentas; cada usuario consume sus propios minutos.</p>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="gpt-live-credit-input" className="text-sm">Minutos</label>
          <input id="gpt-live-credit-input" inputMode="numeric" placeholder={String(summary.credit?.limitMinutes??60)} value={minutes} onChange={e=>setMinutes(e.target.value.replace(/[^0-9]/g,""))} className="h-9 w-24 rounded-lg border px-2"/>
          <select aria-label="Cada cuánto se renuevan" value={period||summary.credit?.period||"mes"} onChange={e=>setPeriod(e.target.value as LiveCreditPeriod)} className="h-9 rounded-lg border px-2"><option value="mes">al mes</option><option value="dia">al día</option><option value="conversacion">por conversación</option></select>
          <button type="submit" disabled={saving||(!minutes&&!period)} className="h-9 rounded-lg bg-[#473a6d] px-3 text-sm font-semibold text-white disabled:opacity-50">{saving?"Guardando…":"Guardar"}</button>
        </div>{message&&<p role="status" className="text-sm">{message}</p>}
      </form>
      <SpeakDentUsageDashboard/>
      <NizaDiagnostics canDevelop={true}/>
      <details className="rounded-lg border border-[#dbd2ca] bg-white p-4 text-sm" data-testid="niza-failures">
        <summary className="cursor-pointer font-semibold">Fallos recientes de Niza ({failures.length})</summary>
        <p className="mt-2 text-xs text-[#6b6a7c]">Registro local de este navegador. No representa todos los usuarios; los reportes agregados están en el historial de incidencias.</p>
        {failures.length?<ol className="mt-2 space-y-1">{failures.slice().reverse().slice(0,20).map((item,index)=><li key={item.at+item.tool+index} className="break-words text-xs">{new Date(item.at).toLocaleString("es-CL",{timeZone:"America/Santiago"})} · {item.tool} · {item.screen} · {item.reason}</li>)}</ol>:<p className="mt-2 text-xs">Sin fallos registrados.</p>}
        {failures.length>0&&<div className="mt-3 flex flex-wrap gap-2"><button type="button" className="rounded border px-3 py-2 text-xs" onClick={()=>{void navigator.clipboard?.writeText(liveFailuresReport(failures)).then(()=>setCopied(true),()=>setCopied(false));}}>{copied?"Copiado":"Copiar fallos"}</button><button type="button" className="rounded border px-3 py-2 text-xs" onClick={()=>{clearLiveFailures();setFailures([]);setCopied(false);}}>Vaciar lista</button></div>}
      </details>
    </>}
  </section>;
}
