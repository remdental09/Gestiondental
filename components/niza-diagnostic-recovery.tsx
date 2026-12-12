"use client";
import {useState} from "react";
import {recoveryActions,recoveryOutcomeText,type RecoveryAction,type RecoveryReceipt} from "@/lib/live-recovery";
export function NizaDiagnosticRecovery(){
 const [selected,setSelected]=useState<RecoveryAction|null>(null);
 const [busy,setBusy]=useState(false);
 const [receipt,setReceipt]=useState<RecoveryReceipt|null>(null);
 const [error,setError]=useState("");
 const choose=(action:RecoveryAction)=>{setSelected(action);setReceipt(null);setError("");};
 const run=async()=>{
  if(!selected||busy)return;
  const action=selected;setBusy(true);setSelected(null);setReceipt(null);setError("");
  try{
   const res=await fetch("/api/live/diagnostic-recovery",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,confirmed:true}),signal:AbortSignal.timeout(12000)});
   const data=await res.json() as {receipt?:RecoveryReceipt;clinicalChanges?:boolean};
   const r=data.receipt;
   if(!res.ok||!r||r.action!==action||!Object.hasOwn(recoveryOutcomeText,r.outcome)||data.clinicalChanges!==false)throw Error("recovery");
   setReceipt(r);
  }catch{setError("No se pudo confirmar el resultado de la comprobación. No se repetirá automáticamente.");}
  finally{setBusy(false);}
 };
 return <section className="min-w-0 space-y-2 rounded-xl border border-[#dac9bc] bg-[#f9f0e9] p-3 text-[#2f2940]" data-testid="niza-recovery">
  <h4 className="text-sm font-semibold">Recuperación supervisada</h4>
  <p className="text-xs text-[#625568]">Solo pruebas técnicas de lectura y cola aislada. Un máximo de dos intentos por autorización. No reinicia sesiones reales ni modifica citas, fichas o configuración.</p>
  {(Object.keys(recoveryActions) as RecoveryAction[]).map(action=><div key={action} className="space-y-1 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs">
   <button type="button" disabled={busy||selected!==null} onClick={()=>choose(action)} className="min-h-11 w-full rounded-lg border border-[#ccb7a6] bg-[#f5ebe2] px-3 py-2 text-left font-medium text-[#51366f] hover:bg-[#ebdcd2] disabled:opacity-50">{recoveryActions[action].label}</button>
   <p>{recoveryActions[action].description}</p>
  </div>)}
  {selected&&<div className="space-y-2 rounded-lg border border-[#ccb7a6] bg-[#f5ebe2] p-3 text-xs" role="group" aria-label="Confirmar recuperación técnica">
   <p><strong>¿Autorizar {recoveryActions[selected].label.toLowerCase()}?</strong></p>
   <p>{recoveryActions[selected].description}</p>
   <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void run()} disabled={busy} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white hover:bg-[#432b60]">Confirmar ejecución</button><button type="button" onClick={()=>setSelected(null)} disabled={busy} className="rounded-lg border border-[#dac9bc] bg-[#fffbf7] px-3 py-2">Cancelar</button></div>
  </div>}
  {busy&&<p role="status" className="text-xs">Comprobación en ejecución…</p>}
  {error&&<p role="alert" className="text-xs text-red-800">{error}</p>}
  {receipt&&<div className="space-y-1 rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-3 text-xs" role="status">
   <strong>{recoveryActions[receipt.action].label}</strong>
   <p>{recoveryOutcomeText[receipt.outcome]}</p>
   <p>Antes: {receipt.before==="ok"?"Correcto":"Fallo"} · Después: {receipt.after==="ok"?"Correcto":"Fallo"} · {receipt.attempts} intento(s).</p>
   <p>{new Date(receipt.checkedAt).toLocaleString("es-CL",{timeZone:"America/Santiago"})} · Sin cambios clínicos.</p>
   <p>Vuelve a comprobar el estado general para actualizar el resto del panel.</p>
  </div>}
 </section>;
}
