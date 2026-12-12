import type {Candidate,ReviewEvent} from "./pharmacology-validation.ts";
export const REGIMEN_SCHEMA_VERSION="adult-fixed-v1";
export const REGIMEN_FIELDS=["indication","presentation","route","dose","interval","duration","quantity","maximum","exclusions","evidence"] as const;
export type RegimenField=typeof REGIMEN_FIELDS[number];
export type RegimenInput=Record<RegimenField,string>;
export const REGIMEN_LABELS:Record<RegimenField,string>={indication:"Indicación específica",presentation:"Forma y concentración exactas",route:"Vía",dose:"Dosis fija por toma",interval:"Intervalo o frecuencia exacta",duration:"Duración fija",quantity:"Cantidad a dispensar",maximum:"Límite y ajustes relevantes",exclusions:"Exclusiones y criterios de no aplicación",evidence:"Enlace HTTPS de la fuente exacta"};
export type RegimenRecord={id:number;candidate_id:string;candidate_hash:string;review_id:number;schema_version:string;regimen_json:string;reviewer_email:string;created_at:string};
export function parseRegimen(raw:unknown):RegimenInput|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==REGIMEN_FIELDS.length)return null;
 const out={} as RegimenInput;
 for(const key of REGIMEN_FIELDS){const v=r[key];if(typeof v!=="string"||!v.trim()||v.length>1000)return null;out[key]=v.trim();}
 try{const u=new URL(out.evidence);if(u.protocol!=="https:"||u.username||u.password)return null;}catch{return null;}
 return out;
}
export function parseRegimenRegistration(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 const regimen=parseRegimen(r.regimen);
 if(!regimen||r.confirmed!==true||typeof r.candidateId!=="string"||r.candidateId.length>150||typeof r.candidateHash!=="string"||!/^[a-f0-9]{64}$/.test(r.candidateHash)||!Number.isSafeInteger(r.reviewId)||Number(r.reviewId)<1)return null;
 return {candidateId:r.candidateId,candidateHash:r.candidateHash,reviewId:Number(r.reviewId),regimen};
}
export function validRegimen(candidate:Candidate,review:ReviewEvent|null,row:RegimenRecord){
 if(!review||review.decision!=="reviewed"||review.id!==row.review_id||candidate.id!==row.candidate_id||candidate.hash!==row.candidate_hash||review.candidate_hash!==candidate.hash||row.schema_version!==REGIMEN_SCHEMA_VERSION)return null;
 try{return parseRegimen(JSON.parse(row.regimen_json));}catch{return null;}
}
export function normalizeCriterion(s:string){return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");}
export function matchReviewedReference(query:{drug:string;indication:string;presentation:string},candidate:Candidate,regimen:RegimenInput){
 return [[query.drug,candidate.drug.principio],[query.indication,regimen.indication],[query.presentation,regimen.presentation]].every(([a,b])=>!!a.trim()&&normalizeCriterion(a)===normalizeCriterion(b));
}
