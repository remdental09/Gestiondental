import type {NucleoDrug} from "./vademecum.ts";
export const VALIDATION_FIELDS=["indication","presentation","dose","interval","duration","maximum","contraindications","localContext"] as const;
export const VALIDATION_LABELS:Record<typeof VALIDATION_FIELDS[number],string>={indication:"Indicación odontológica en adultos",presentation:"Presentación, concentración y vía",dose:"Dosis por toma",interval:"Frecuencia",duration:"Duración y cantidad",maximum:"Límite diario y ajustes (o ausencia justificada)",contraindications:"Contraindicaciones, precauciones e interacciones",localContext:"Aplicabilidad en Chile y fuente complementaria"};
export type Candidate={id:string;source:"sdcep"|"chile";drug:NucleoDrug;hash:string;precheck:string};
export type ReviewDecision="reviewed"|"correction_requested";
export type ReviewEvent={id:number;candidate_id:string;candidate_hash:string;decision:ReviewDecision;reviewer_email:string;reviewed_at:string;note:string;scope:string;evidence:string;previous_id:number};
export function parseValidation(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 if(typeof v.id!=="string"||v.id.length>150||typeof v.hash!=="string"||!/^[a-f0-9]{64}$/.test(v.hash)||!Number.isSafeInteger(v.previousId)||Number(v.previousId)<0||!(v.decision==="reviewed"||v.decision==="correction_requested"))return null;
 const clean=(x:unknown,max:number)=>typeof x==="string"&&x.length<=max?x.trim():"";
 const note=clean(v.note,2000),scope=clean(v.scope,1000),evidence=clean(v.evidence,1000);
 if(!note)return null;
 if(v.decision==="reviewed"){
  if(!scope||!/^https:\/\//.test(evidence)||!Array.isArray(v.checks)||v.checks.length!==VALIDATION_FIELDS.length||!VALIDATION_FIELDS.every(k=>(v.checks as unknown[]).includes(k))||v.confirmed!==true)return null;
 }
 return {id:v.id,hash:v.hash,previousId:Number(v.previousId),decision:v.decision as ReviewDecision,note,scope,evidence};
}
export function clinicalReviewer(reg:{status:string;profession:string}|null){
 return !!reg&&reg.status==="aprobado"&&/\bcirujan[oa]\s+dentista\b|\bodontolog[oa]\b/.test(reg.profession.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase());
}
export async function candidateFingerprint(source:string,drug:NucleoDrug,precheck:string){
 const bytes=new TextEncoder().encode(JSON.stringify({version:1,source,drug,precheck}));
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
export function currentReview(candidate:Pick<Candidate,"id"|"hash">,events:ReviewEvent[]){
 return events.filter(e=>e.candidate_id===candidate.id&&e.candidate_hash===candidate.hash).sort((a,b)=>b.id-a.id)[0]??null;
}
