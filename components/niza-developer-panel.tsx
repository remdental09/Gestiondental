"use client";

import {DeveloperVoiceMetricsPanel} from "@/components/developer-voice-metrics";
import type {DeveloperVoiceMetrics} from "@/lib/developer-voice-metrics";
import { NizaOperationCenter } from "@/components/niza-operation-center";
import { useEffect, useState } from "react";
import { SpeakDentUsageDashboard } from "@/components/speakdent-usage-dashboard";
import { NizaDiagnostics } from "@/components/niza-diagnostics";
import { clearLiveFailures, liveFailuresReport, readLiveFailures, type NizaFailure } from "@/lib/live-failures";
import { formatLiveUsd } from "@/lib/live-credit";
import { NizaAllocationPanel } from "@/components/niza-allocation-panel";
import { NizaVoiceModelsPanel } from "@/components/niza-voice-models-panel";

type Credit = { limitMinutes: number };
type Summary = { accountUsage?:DeveloperVoiceMetrics|null; efficiency?:{measured:number;observed:number;speech:number;work:number;quiet:number;unconfirmed:number}|null; canEditCredit: boolean; credit: Credit | null; officialOrganizationCost: {amountUsd:number;currency:string}|null; officialCostConfigured:boolean };

export function NizaDeveloperPanel() {
  const [summary,setSummary]=useState<Summary|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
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
  return <section className="space-y-4 rounded-xl border border-[#dbd2ca] bg-[#f8f2ec] p-4 md:p-5" data-testid="niza-developer-panel">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-semibold text-[#2b2540]">Niza · administración técnica</h2><p className="text-sm text-[#6b6a7c]">Uso global, créditos y diagnóstico. Exclusivo del equipo de desarrollo.</p></div><button type="button" onClick={()=>void load()} disabled={loading} className="rounded-lg border border-[#dbd2ca] bg-white px-3 py-2 text-sm">{loading?"Actualizando…":"Actualizar"}</button></div>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    {summary?.canEditCredit&&<DeveloperVoiceMetricsPanel data={summary.accountUsage}/>}
    {summary?.canEditCredit&&<>
      <NizaOperationCenter/>
      <div className="rounded-lg border border-[#dbd2ca] bg-white p-4" data-testid="niza-organization-cost">
        <h3 className="font-semibold">Gasto oficial de la organización</h3>
        <p className="mt-1 text-2xl font-semibold">{summary.officialOrganizationCost?formatLiveUsd(summary.officialOrganizationCost.amountUsd,summary.officialOrganizationCost.currency.toUpperCase()):"No disponible"}</p>
        <p className="text-xs text-[#6b6a7c]">{summary.officialOrganizationCost?"Costo reportado para el mes":summary.officialCostConfigured?"No se pudo consultar el costo oficial.":"Falta configurar OPENAI_ADMIN_KEY en el Worker."}</p>
        <p className="mt-2 text-xs text-[#6b6a7c]">La voz activa cuesta US$0,05/min y la espera US$0,02/min. El video de Live 1.2 cuesta US$0,07/min en total mientras se comparte. La estimación de voz excluye el recargo de video. Las herramientas y el modelo backend se facturan aparte.</p>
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
      <NizaVoiceModelsPanel/>
      <NizaAllocationPanel/>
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
