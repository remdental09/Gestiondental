import {DOSE_UNITS,TIME_UNITS,parseAmount,parseMedications,autoQuantityText,medicationDosis,type Medication,type ClinicalDocumentContent} from "./clinical-documents.ts";
import type {RegimenInput} from "./pharmacology-regimens.ts";
import {parsePatientAssessment} from "./pharmacology-patient-assessment.ts";
export const TRANSFER_VERSION="supervised-adult-v1";
const norm=(s:string)=>s.normalize("NFC").trim().toLowerCase().replace(/\s+/g," ");
function exactAmount(s:string,units:Record<string,{singular:string;plural:string}>){
 const m=norm(s).match(/^([0-9]+(?:[.,][0-9]{1,2})?) (.+)$/);
 if(!m)return null;
 const n=parseAmount(m[1]);if(n===null)return null;
 const keys=Object.keys(units).filter(k=>[units[k].singular,units[k].plural].map(norm).includes(m[2]));
 if(keys.length!==1)return null;
 return {amount:String(n),unit:keys[0]};
}
/** Solo formatos fijos inequívocos; sin inferir concentración, convertir mg/mL ni escoger alternativas. */
export function exactMedication(principle:string,r:RegimenInput):Medication|null{
 const dose=exactAmount(r.dose,DOSE_UNITS);
 const interval=exactAmount(r.interval.replace(/^cada\s+/i,""),TIME_UNITS);
 const duration=exactAmount(r.duration.replace(/^por\s+/i,""),TIME_UNITS);
 const name=principle.trim()+" · "+r.presentation.trim();
 if(!dose||!interval||!duration||!name.trim()||name.length>160||r.route.length>60||r.quantity.length>80)return null;
 const med:Medication={nombre:name,dosis:"",via:r.route,cantidad:r.quantity,posologia:dose.amount,unidad:dose.unit,cada:interval.amount,cadaUnidad:interval.unit,duracion:duration.amount,duracionUnidad:duration.unit,indicaciones:""};
 const quantity=autoQuantityText(med);
 // La primera versión solo admite cantidad calculable que coincide literalmente con la registrada.
 if(!quantity||norm(quantity)!==norm(r.quantity))return null;
 med.dosis=medicationDosis(med);
 const roundtrip=parseMedications([med])[0];
 if(!roundtrip||roundtrip.nombre!==med.nombre||roundtrip.via!==med.via||roundtrip.cantidad!==med.cantidad||roundtrip.dosis!==med.dosis)return null;
 return med;
}
/** Inicialmente solo formulario sin prescripción; no descartar filas incompletas ni sobrescribir texto. */
export function blankPrescription(content:ClinicalDocumentContent){
 if(content.prescripcion?.trim()||content.instrucciones?.trim())return false;
 const raw=content.medicamentos?.trim();
 if(!raw)return true;
 try{const rows=JSON.parse(raw);return Array.isArray(rows)&&rows.length===0;}catch{return false;}
}
export function parseTransferRequest(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 const q=parsePatientAssessment({patientId:r.patientId,drug:r.drug,indication:r.indication,presentation:r.presentation});
 if(!q||!r.content||typeof r.content!=="object"||Array.isArray(r.content))return null;
 const content=r.content as ClinicalDocumentContent;
 if(Object.values(content).some(v=>typeof v!=="string")||!blankPrescription(content))return null;
 if(r.mode==="preview")return {...q,mode:"preview" as const,content};
 if(r.mode==="confirm"&&r.confirmed===true&&typeof r.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(r.fingerprint))return {...q,mode:"confirm" as const,content,fingerprint:r.fingerprint};
 return null;
}
export async function transferFingerprint(value:unknown){
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([TRANSFER_VERSION,value])));
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
