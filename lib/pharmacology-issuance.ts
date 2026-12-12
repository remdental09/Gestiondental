import {reviewPrescription,PHARMACOLOGY_REVIEW_VERSION,type PrescriptionReview} from "./pharmacology-review.ts";
import type {PatientSafetyInput} from "./drug-safety.ts";
import type {ClinicalDocumentContent} from "./clinical-documents.ts";
export const ISSUANCE_REVIEW_VERSION="prescription-issuance-v1";
export type IssuanceConfirmation={fingerprint:string;confirmed:true;majorAcknowledged:boolean;rationale:string};
export function parseIssuanceConfirmation(raw:unknown):IssuanceConfirmation|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(typeof r.fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(r.fingerprint)||r.confirmed!==true||typeof r.majorAcknowledged!=="boolean"||typeof r.rationale!=="string"||r.rationale.length>2000)return null;
 return {fingerprint:r.fingerprint,confirmed:true,majorAcknowledged:r.majorAcknowledged,rationale:r.rationale.trim()};
}
export function issuanceReview(content:ClinicalDocumentContent,safety:PatientSafetyInput):PrescriptionReview{
 const review=reviewPrescription(content,safety);
 // A falta de datos no se interpreta como normalidad, incluso en texto libre/magistral.
 if(!safety.anamnesis)review.issues.push({row:null,kind:"coverage",message:"No hay anamnesis estructurada; comprueba antecedentes, alergias y medicamentos."});
 return review;
}
export function reviewNeedsRationale(review:PrescriptionReview){return review.issues.length>0;}
export function checkIssuanceConfirmation(c:IssuanceConfirmation,review:PrescriptionReview,fingerprint:string){
 if(c.fingerprint!==fingerprint)return "La receta o los antecedentes cambiaron; vuelve a revisar.";
 if(review.issues.some(i=>i.kind==="major")&&!c.majorAcknowledged)return "Confirma expresamente las alertas mayores y documenta su resolución clínica.";
 if(reviewNeedsRationale(review)&&c.rationale.trim().length<10)return "Documenta cómo resolviste las alertas o comprobaste la información no cubierta.";
 return null;
}
export async function issuanceReviewFingerprint(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify([ISSUANCE_REVIEW_VERSION,PHARMACOLOGY_REVIEW_VERSION,value]));
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
