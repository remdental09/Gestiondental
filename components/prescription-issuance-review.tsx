"use client";
import {useState,useRef} from "react";
import type {PrescriptionReview} from "@/lib/pharmacology-review";
type Preview={fingerprint:string;documentId:number;patientId:number;content:string;review:PrescriptionReview;requiresReason:boolean};
export function PrescriptionIssuanceReview({id,patientId,patientName,content,onIssued}:{id:number;patientId:number;patientName:string;content:string;onIssued:()=>void}){
 const [preview,setPreview]=useState<Preview|null>(null),[reason,setReason]=useState(""),[source,setSource]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const locked=useRef(false);
 const run=async(mode:"preview"|"issue",button:HTMLButtonElement)=>{
  if(locked.current||mode==="issue"&&(!preview||!confirmed||preview.requiresReason&&!reason.trim()))return;
  locked.current=true;setBusy(true);setError("");
  try{
   const res=await fetch(mode==="preview"?"/api/documentos/revision-emision":"/api/documentos/emitir",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(mode==="preview"?{id,patientId}:{id,rxReview:{fingerprint:preview?.fingerprint,confirmed:true,reason,source}}),signal:AbortSignal.timeout(15000)});
   const data=await res.json() as Partial<Preview> & {error?:string;document?:{id:number;status:string;verifyToken?:string|null}};
   if(!button.isConnected)return;
   if(!res.ok)throw Error(data.error||"No se pudo completar la revisión.");
   if(mode==="preview"){
    if(data.documentId!==id||data.patientId!==patientId||data.content!==content||!Array.isArray(data.review?.issues)||typeof data.fingerprint!=="string")throw Error("La receta cambió. Actualiza los documentos y vuelve a abrirla.");
    setPreview(data as Preview);setConfirmed(false);
   }else{
    if(data.document?.id!==id||data.document?.status!=="emitido"||!data.document?.verifyToken)throw Error("No se pudo confirmar la emisión. Actualiza los documentos.");
    setPreview(null);setConfirmed(false);onIssued();
   }
  }catch(e){setPreview(null);setConfirmed(false);setError(e instanceof Error?e.message:"No se pudo completar. Actualiza el estado antes de reintentar.");}
  finally{locked.current=false;setBusy(false);}
 };
 return <section data-live-human-only="" data-testid="prescription-issuance-review" className="mb-4 min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3eae4] p-4 text-sm print:hidden">
 <h3 className="font-semibold">Revisión farmacológica antes de emitir</h3>
 <p>Paciente: <strong>{patientName}</strong> · Borrador {id}. El cribado de reglas es parcial; no certifica seguridad ni sustituye el criterio clínico.</p>
 <button type="button" disabled={busy} onClick={e=>{if(e.nativeEvent.isTrusted)void run("preview",e.currentTarget);}} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white disabled:opacity-50">{busy?"Procesando…":"Revisar receta y antecedentes actuales"}</button>
 {error&&<p role="alert" className="break-words text-red-900">{error}</p>}
 {preview&&<div className="space-y-2 rounded-lg bg-[#fffbf7] p-3">
 {preview.review.issues.length===0?<p>No se detectaron alertas mediante las reglas disponibles. No equivale a una receta segura.</p>:preview.review.issues.map((i,n)=><p key={n} className={i.kind==="major"?"font-semibold text-red-900":"text-amber-900"}>{i.kind==="major"?"Alerta importante":i.kind==="precaution"?"Precaución":"Límite de cobertura"}{i.row?" · Medicamento "+i.row:""}: {i.message}</p>)}
 <label className="block">Fundamento clínico {preview.requiresReason?"(obligatorio ante alertas o límites)":"(opcional)"}<textarea disabled={busy} rows={3} maxLength={2000} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}} className="mt-1 w-full rounded-lg border border-[#ccb7a6] bg-white p-2"/></label>
 <label className="block">Fuente consultada o pauta propia (declaración opcional del profesional)<input disabled={busy} maxLength={1000} value={source} onChange={e=>{setSource(e.target.value);setConfirmed(false);}} className="mt-1 min-h-11 w-full rounded-lg border border-[#ccb7a6] bg-white p-2"/></label>
 <label className="flex items-start gap-2"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>{if(e.nativeEvent.isTrusted)setConfirmed(e.target.checked);}}/>Confirmo personalmente la revisión del borrador completo, su indicación, pauta, antecedentes, contraindicaciones e interacciones, y asumo la decisión clínica de emitirlo.</label>
 <button type="button" disabled={busy||!confirmed||preview.requiresReason&&!reason.trim()} onClick={e=>{if(e.nativeEvent.isTrusted)void run("issue",e.currentTarget);}} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white disabled:opacity-50">Confirmar revisión y emitir con QR</button>
 </div>}
 </section>;
}
