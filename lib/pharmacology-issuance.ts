import {reviewPrescription,PHARMACOLOGY_REVIEW_VERSION} from "./pharmacology-review.ts";
import {parseMedications,parseAmount,hasStructuredMedicationData,TIME_UNITS,type ClinicalDocumentContent} from "./clinical-documents.ts";
import {normalizeAnamnesis} from "./anamnesis.ts";
import {ageYearsFromBirthDate} from "./drug-safety.ts";
export const ISSUANCE_REVIEW_VERSION="rx-issuance-v1";
export type RxSnapshot={id:number;owner_id:string;patient_id:number;kind:string;content:string;created_by:string;status:string;birth_date:string;allergies:string;history:string;patient_updated_at:string;anamnesis_data:string|null;anamnesis_updated_at:string|null};
export type RxDecision={fingerprint:string;confirmed:true;reason:string;source:string;channel?:"voice"};
export function parseRxDecision(value:unknown):RxDecision|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const r=value as Record<string,unknown>;
 if(r.confirmed!==true||typeof r.fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(r.fingerprint)||typeof r.reason!=="string"||r.reason.length>2000||typeof r.source!=="string"||r.source.length>1000)return null;
 if(r.channel!==undefined&&r.channel!=="voice")return null;
 return {fingerprint:r.fingerprint,confirmed:true,reason:r.reason.trim(),source:r.channel==="voice"?"Confirmación por voz declarada por el profesional autenticado":r.source.trim(),...(r.channel==="voice"?{channel:"voice" as const}:{})};
}
export function screenRx(snapshot:RxSnapshot,date:string){
 const raw:unknown=JSON.parse(snapshot.content);
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.values(raw).some(v=>typeof v!=="string"))throw Error("Contenido de receta inválido.");
 const content=raw as ClinicalDocumentContent;
 // No ocultar filas inválidas ni aceptar una receta sin medicamentos o fórmula.
 if(content.medicamentos?.trim()){
  const list:unknown=JSON.parse(content.medicamentos);
  if(!Array.isArray(list)||list.length!==parseMedications(content.medicamentos).length)throw Error("Revisa los medicamentos incompletos del borrador.");
 }
 const meds=parseMedications(content.medicamentos);
 if(!meds.length&&!content.prescripcion?.trim())throw Error("La receta no contiene una prescripción.");
 const rawAnamnesis:unknown=snapshot.anamnesis_data===null?null:JSON.parse(snapshot.anamnesis_data);
 if(snapshot.anamnesis_data!==null&&(!rawAnamnesis||typeof rawAnamnesis!=="object"||Array.isArray(rawAnamnesis)))throw Error("Anamnesis inválida.");
 const a=rawAnamnesis===null?null:normalizeAnamnesis(rawAnamnesis);
 const review=reviewPrescription(content,{ageYears:ageYearsFromBirthDate(snapshot.birth_date,date),legacyAllergies:snapshot.allergies,legacyHistory:snapshot.history,anamnesis:a});
 for(const [index,med] of meds.entries()){
  if(!med.dosis.trim()||!med.via.trim())throw Error("Completa dosis y vía de cada medicamento.");
  if(hasStructuredMedicationData(med)&&(!med.unidad||!parseAmount(med.posologia)||!parseAmount(med.cada)||!parseAmount(med.duracion)||!med.cadaUnidad||!TIME_UNITS[med.cadaUnidad]||!med.duracionUnidad||!TIME_UNITS[med.duracionUnidad]))throw Error("Completa la pauta estructurada de cada medicamento.");
  if(!med.cantidad.trim())review.issues.push({row:index+1,kind:"coverage",message:"Cantidad a dispensar no registrada; confirmar antes de emitir."});
  if(!med.unidad)review.issues.push({row:index+1,kind:"coverage",message:"Pauta de texto libre; comprobar dosis, frecuencia y duración manualmente."});
 }
 if(a&&!a.pregnancy)review.issues.push({row:null,kind:"coverage",message:"Estado de embarazo/lactancia no consignado; confirmar si corresponde."});
 if(a&&!a.anticoagulants)review.issues.push({row:null,kind:"coverage",message:"Uso de anticoagulantes no confirmado en anamnesis."});
 if(!a)review.issues.push({row:null,kind:"coverage",message:"No hay anamnesis estructurada disponible."});
 if(snapshot.kind==="receta_magistral")review.issues.push({row:null,kind:"coverage",message:"Fórmula magistral: composición, concentración, compatibilidad y preparación requieren revisión manual."});
 const counts={major:review.issues.filter(x=>x.kind==="major").length,precaution:review.issues.filter(x=>x.kind==="precaution").length,coverage:review.issues.filter(x=>x.kind==="coverage").length};
 return {review,counts,requiresReason:review.issues.length>0,version:ISSUANCE_REVIEW_VERSION,engineVersion:PHARMACOLOGY_REVIEW_VERSION,canCertifySafety:false as const};
}
export async function rxFingerprint(snapshot:RxSnapshot,date:string,actor:string){
 const bytes=new TextEncoder().encode(JSON.stringify([ISSUANCE_REVIEW_VERSION,PHARMACOLOGY_REVIEW_VERSION,date,actor,snapshot]));
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}

/** Los límites de cobertura no son alertas mayores. En voz, basta la autorización expresa del folio; si hay alerta mayor se registra el fundamento dictado. */
export function needsRxReason(result:{requiresReason:boolean;counts:{major:number}},decision:RxDecision){return decision.channel==="voice"?result.counts.major>0:result.requiresReason;}
