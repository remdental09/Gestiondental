"use client";
import {useState} from "react";
import type {ClinicalDocumentContent} from "@/lib/clinical-documents";
import type {PrescriptionReview} from "@/lib/pharmacology-review";
export function PharmacologyReviewCard({patientId,content}:{patientId:number;content:ClinicalDocumentContent}){
 const [review,setReview]=useState<{value:PrescriptionReview;key:string;checkedAt:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const key=JSON.stringify([patientId,content.medicamentos??"",content.prescripcion??"",content.instrucciones??""]);
 const current=review?.key===key?review:null;
 const check=async()=>{
  setBusy(true);setError("");setReview(null);
  try{
   const res=await fetch("/api/documentos/revision-farmacologica",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId,content}),signal:AbortSignal.timeout(12000)});
   const data=await res.json() as {review?:PrescriptionReview;checkedAt?:string};
   if(!res.ok||!data.review||data.review.canCertifySafety!==false||!Array.isArray(data.review.issues)||!data.checkedAt)throw Error("review");
   setReview({value:data.review,key,checkedAt:data.checkedAt});
  }catch{setError("No se pudo completar el cribado. Revisa manualmente; no se verificó la seguridad.");}
  finally{setBusy(false);}
 };
 return <section className="mt-4 min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3eae4] p-3 text-sm text-[#2f2940]" data-testid="pharmacology-review">
  <h3 className="font-semibold">Revisión farmacológica · Niza</h3>
  <p className="text-xs">Cribado parcial con reglas existentes pendientes de validación clínica. No recomienda dosis ni certifica seguridad. Consulta los antecedentes actuales y no cambia la receta.</p>
  <button type="button" disabled={busy} onClick={()=>void check()} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 font-medium text-white disabled:opacity-50">{busy?"Revisando…":"Revisar receta"}</button>
  {error&&<p role="alert" className="text-xs text-red-800">{error}</p>}
  {review&&!current&&<p className="text-xs text-amber-900" role="status">La receta cambió; vuelve a revisarla.</p>}
  {current&&<div className="space-y-2">
    <p className="text-xs">{current.value.medicationCount} medicamentos estructurados · {current.value.version} · {new Date(current.checkedAt).toLocaleString("es-CL",{timeZone:"America/Santiago"})}</p>
    {!current.value.issues.length&&<p className="text-xs">No se detectaron alertas en las reglas disponibles. Esto no equivale a una receta segura.</p>}
    {current.value.issues.map((i,n)=><p key={n} className={"break-words rounded-lg border border-[#dac9bc] bg-[#fffbf7] p-2 text-xs "+(i.kind==="major"?"text-red-900":"text-[#625568]")}><strong>{i.kind==="major"?"Alerta importante":i.kind==="precaution"?"Precaución":"Cobertura limitada"}{i.row?" · Medicamento "+i.row:""}: </strong>{i.message}</p>)}
    <p className="text-xs font-semibold">El profesional debe revisar composición, indicación, pauta, interacciones y contraindicaciones antes de emitir.</p>
  </div>}
 </section>;
}
