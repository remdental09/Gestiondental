"use client";
import {useState,useRef} from "react";
import type {PrescriptionReview} from "@/lib/pharmacology-review";
import type {IssuanceConfirmation} from "@/lib/pharmacology-issuance";
type Preview={review:PrescriptionReview;fingerprint:string;documentId:number;patientId:number;content:string};
export function PrescriptionIssuanceCard({id,patientId,content,busy,onIssue}:{id:number;patientId:number;content:string;busy:boolean;onIssue:(confirmation:IssuanceConfirmation)=>Promise<boolean>}){
 const [preview,setPreview]=useState<Preview|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(""),[confirmed,setConfirmed]=useState(false),[major,setMajor]=useState(false),[reason,setReason]=useState("");
 const lock=useRef(false);
 const load=async(button:HTMLButtonElement)=>{
  if(lock.current)return;lock.current=true;setLoading(true);setError("");setPreview(null);setConfirmed(false);setMajor(false);setReason("");
  try{
   const res=await fetch("/api/documentos/revision-emision?id="+id,{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(12000)});
   const d=await res.json() as Partial<Preview>&{error?:string};
   if(!button.isConnected)return;
   if(!res.ok||d.documentId!==id||d.patientId!==patientId||d.content!==content||!d.review||d.review.canCertifySafety!==false||!Array.isArray(d.review.issues)||!d.fingerprint)throw Error(d.error||"El folio cambió o no se pudo comprobar. Actualiza el documento.");
   setPreview(d as Preview);
  }catch(e){setError(e instanceof Error?e.message:"No se pudo comprobar.");}finally{lock.current=false;setLoading(false);}
 };
 const issue=async()=>{
  if(!preview||!confirmed||lock.current)return;
  lock.current=true;setLoading(true);setError("");
  try{const ok=await onIssue({fingerprint:preview.fingerprint,confirmed:true,majorAcknowledged:major,rationale:reason.trim()});if(!ok){setPreview(null);setConfirmed(false);setMajor(false);setError("No se emitió. Comprueba el aviso y vuelve a revisar.");}}
  finally{lock.current=false;setLoading(false);}
 };
 const issues=preview?.review.issues??[],hasMajor=issues.some(i=>i.kind==="major");
 return <section data-live-human-only="" data-testid="prescription-issuance-review" className="mb-4 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3eae4] p-4 text-sm text-[#2f2940] print:hidden">
  <h3 className="font-semibold">Revisión farmacológica obligatoria · Folio {id}</h3>
  <p className="text-xs">Revisión del borrador guardado y antecedentes actuales. Las reglas tienen cobertura parcial y no certifican seguridad. El autor de la receta debe verificar la indicación, fuente, posología, interacciones y contraindicaciones.</p>
  <button type="button" disabled={loading||busy} onClick={e=>{if(e.nativeEvent.isTrusted)void load(e.currentTarget);}} className="min-h-11 rounded-lg bg-[#51366f] px-3 text-white disabled:opacity-50">{loading?"Comprobando…":"Revisar folio antes de emitir"}</button>
  {error&&<p role="alert" className="text-red-900">{error}</p>}
  {preview&&<div className="space-y-3 rounded-lg bg-[#fffbf7] p-3">
   <p className="font-medium">{preview.review.medicationCount} medicamentos estructurados · {issues.length} avisos de cribado</p>
   {!issues.length&&<p>No se detectaron alertas con las reglas disponibles; esto no acredita seguridad.</p>}
   {issues.map((i,n)=><p key={n} className={"break-words rounded-lg border border-[#dac9bc] p-2 text-xs "+(i.kind==="major"?"text-red-900":"text-[#625568]")}><strong>{i.kind==="major"?"Alerta mayor":i.kind==="precaution"?"Precaución":"Cobertura limitada"}{i.row?" · Medicamento "+i.row:""}: </strong>{i.message}</p>)}
   {issues.length>0&&<label className="block">Fundamento y resolución clínica de los avisos (obligatorio)<textarea disabled={loading||busy} rows={3} maxLength={2000} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);setMajor(false);}} className="mt-1 w-full rounded-lg border border-[#ccb7a6] bg-white p-2"/></label>}
   {hasMajor&&<label className="flex items-start gap-2 text-red-900"><input type="checkbox" disabled={loading||busy} checked={major} onChange={e=>{if(e.nativeEvent.isTrusted)setMajor(e.target.checked);}}/>He revisado cada alerta mayor y documentado su resolución clínica. Si sigue vigente una contraindicación, no debo emitir esta receta.</label>}
   <label className="flex items-start gap-2"><input type="checkbox" disabled={loading||busy} checked={confirmed} onChange={e=>{if(e.nativeEvent.isTrusted)setConfirmed(e.target.checked);}}/>Confirmo personalmente la revisión integral de este folio, sus antecedentes y pauta. Deseo emitirlo con QR.</label>
   <button type="button" disabled={loading||busy||!confirmed||(hasMajor&&!major)||(issues.length>0&&reason.trim().length<10)} onClick={e=>{if(e.nativeEvent.isTrusted)void issue();}} className="min-h-11 rounded-lg bg-[#51366f] px-3 text-white disabled:opacity-50">Confirmar revisión y emitir con QR</button>
  </div>}
 </section>;
}
