"use client";
import {useState,useRef} from "react";
import type {ClinicalDocumentContent,Medication} from "@/lib/clinical-documents";
import {blankPrescription} from "@/lib/pharmacology-transfer";
import type {AssessmentIssue} from "@/lib/pharmacology-patient-assessment";
type Preview={medication:Medication;reference:{principle:string;indication:string;presentation:string;source:string;reviewId:number;version:string};exclusions:string;maximum:string;assessment:{issues:AssessmentIssue[]};fingerprint:string};
export function PharmacologyTransferCard({patientId,content,onApply}:{patientId:number;content:ClinicalDocumentContent;onApply:(medication:Medication,expected:ClinicalDocumentContent)=>void}){
 const [drug,setDrug]=useState(""),[indication,setIndication]=useState(""),[presentation,setPresentation]=useState(""),[preview,setPreview]=useState<Preview|null>(null),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(""),[issues,setIssues]=useState<AssessmentIssue[]>([]),[busy,setBusy]=useState(false);
 const locked=useRef(false);
 const key=JSON.stringify([patientId,content,drug,indication,presentation]);
 const latest=useRef(key);
 const reviewedKey=useRef("");
 const current=preview&&reviewedKey.current===key?preview:null;
 const reset=()=>{setPreview(null);setConfirmed(false);setIssues([]);setError("");};
 const run=async(mode:"preview"|"confirm",button:HTMLButtonElement)=>{
  if(locked.current||!blankPrescription(content)||mode==="confirm"&&(!current||!confirmed))return;
  locked.current=true;setBusy(true);setError("");setIssues([]);
  try{
   const res=await fetch("/api/documentos/traslado-farmacologico",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({patientId,content,drug,indication,presentation,mode,...(mode==="confirm"?{confirmed:true,fingerprint:current?.fingerprint}:{})}),signal:AbortSignal.timeout(12000)});
   const data=await res.json() as {preview?:Preview;transferred?:boolean;medication?:Medication;assessment?:{issues:AssessmentIssue[]};message?:string};
   if(!button.isConnected||latest.current!==key)return;
   if(!res.ok){setIssues(data.assessment?.issues??[]);setPreview(null);setConfirmed(false);throw Error(data.message||"No se pudo comprobar la pauta.");}
   if(mode==="preview"&&data.preview){reviewedKey.current=key;setPreview(data.preview);setConfirmed(false);}
   else if(mode==="confirm"&&data.transferred===true&&data.medication&&current&&JSON.stringify(data.medication)===JSON.stringify(current.medication)){onApply(data.medication,content);reset();}
   else throw Error("Respuesta no verificable.");
  }catch(e){setError(e instanceof Error?e.message:"No se pudo comprobar la pauta.");}
  finally{locked.current=false;setBusy(false);}
 };
 // El componente se remonta al cambiar paciente o borrador. Los criterios no se editan durante una solicitud.
 if(!blankPrescription(content))return null;
 return <section data-live-human-only="" data-testid="pharmacology-transfer" className="mt-4 min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3eae4] p-3 text-sm text-[#2f2940]">
 <h3 className="font-semibold">Importar pauta revisada · Solo profesional</h3><p className="text-xs">Selecciona los criterios exactos de una pauta registrada. Solo para una receta vacía y adulta; no elige tratamiento. El cribado es parcial y no certifica seguridad. La incorporación no guarda ni emite.</p>
 {([{label:"Principio activo exacto",value:drug,set:setDrug},{label:"Indicación exacta",value:indication,set:setIndication},{label:"Presentación exacta",value:presentation,set:setPresentation}]).map(x=><label key={x.label} className="block text-xs">{x.label}<input disabled={busy} value={x.value} maxLength={500} onChange={e=>{reset();x.set(e.target.value);}} className="mt-1 min-h-11 w-full rounded-lg border border-[#ccb7a6] bg-white p-2 text-sm"/></label>)}
 <button type="button" disabled={busy||![drug,indication,presentation].every(s=>s.trim())} onClick={e=>{if(e.nativeEvent.isTrusted){latest.current=key;reset();void run("preview",e.currentTarget);}}} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white disabled:opacity-50">{busy?"Verificando…":"Ver pauta revisada"}</button>
 {error&&<p role="alert" className="break-words text-red-900">{error}</p>}{issues.map((i,n)=><p key={n} className="break-words text-xs text-amber-900">{i.message}</p>)}
 {current&&<div className="space-y-2 rounded-lg bg-[#fffbf7] p-3">
 <p className="font-semibold break-words">{current.medication.nombre}</p><p>Indicación: {current.reference.indication}</p><p>Pauta registrada: {current.medication.dosis}</p><p>Vía: {current.medication.via}</p><p>Cantidad: {current.medication.cantidad}</p><p>Límite y ajustes: {current.maximum}</p><p>Exclusiones: {current.exclusions}</p><a href={current.reference.source} target="_blank" rel="noreferrer" className="break-all text-[#51366f] underline">Fuente revisada</a>
 {current.assessment.issues.map((i,n)=><p key={n} className="text-xs">{i.message}</p>)}
 <label className="flex items-start gap-2 text-xs"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>{if(e.nativeEvent.isTrusted)setConfirmed(e.target.checked);}}/>Confirmo personalmente que revisé la indicación, presentación, pauta, exclusiones y antecedentes actuales; deseo incorporarla a este formulario.</label>
 <button type="button" disabled={busy||!confirmed} onClick={e=>{if(e.nativeEvent.isTrusted){latest.current=key;void run("confirm",e.currentTarget);}}} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white disabled:opacity-50">Incorporar al borrador</button>
 </div>}
 </section>;
}
