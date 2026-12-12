import type {DiagnosticRow} from "./live-diagnostics.ts";
import {pharmacologyVoiceReference,reviewPrescription} from "./pharmacology-review.ts";
import {parseRxDecision} from "./pharmacology-issuance.ts";
import {exactMedication} from "./pharmacology-transfer.ts";
export const PHARMA_TABLES={
 pharmacology_validation_events:["id","candidate_id","candidate_hash","decision","reviewer_email","reviewed_at"],
 pharmacology_regimens:["id","candidate_id","candidate_hash","review_id","schema_version","regimen_json"],
 prescription_review_receipts:["document_id","owner_id","patient_id","reviewer_id","fingerprint","content_hash","alert_counts","review_version","engine_version"]
} as const;
export type PharmaTable=keyof typeof PHARMA_TABLES;
export function pharmaSchemaRow(table:PharmaTable,columns:string[]):DiagnosticRow{
 const labels={pharmacology_validation_events:"Registro de revisión farmacológica",pharmacology_regimens:"Registro de pautas específicas",prescription_review_receipts:"Comprobantes de revisión al emitir"};
 const status=columns.length===0?"warning":PHARMA_TABLES[table].every(c=>columns.includes(c))?"ok":"error";
 return {id:table,label:labels[table],status,detail:status==="warning"?"Tabla aún no inicializada o ausente; requiere comprobar el despliegue y el flujo correspondiente.":status==="ok"?"Columnas esenciales presentes. No se leyeron registros ni se verificó una escritura.":"Faltan columnas esenciales; revisar esquema y versión."};
}
export function pharmaCatalogRow(enabled:boolean,names:string[]):DiagnosticRow{
 const expected=["consult_vademecum","consult_reviewed_regimen","assess_reviewed_regimen"];
 if(!enabled)return {id:"pharma_catalog",label:"Herramientas farmacológicas de voz",status:"untested",detail:"Vademécum desactivado por configuración. No se abrió una sesión de voz."};
 const pass=expected.every(n=>names.includes(n));
 return {id:"pharma_catalog",label:"Herramientas farmacológicas de voz",status:pass?"ok":"error",detail:pass?"Tres herramientas registradas. No se comprobó una conversación real.":"Faltan herramientas de consulta o cribado; revisar catálogo y configuración."};
}
/** Solo datos inventados, sin medicamentos reales, paciente, red, escritura ni modelo. */
export function pharmaSyntheticChecks():DiagnosticRow[]{
 const run=(id:string,label:string,fn:()=>boolean):DiagnosticRow=>{
  try{if(fn())return {id,label,status:"ok",detail:"Prueba sintética superada; no demuestra validación clínica ni disponibilidad del flujo real."};}catch{/* información fija */}
  return {id,label,status:"error",detail:"Falló una prueba sintética. No repetir acciones clínicas; revisar las pruebas automatizadas."};
 };
 return [
  run("pharma_reference_guard","Barrera de referencias no verificadas",()=>pharmacologyVoiceReference({found:false,message:"Prueba"}).proposalAllowed===false),
  run("pharma_review_guard","Cribado y límites de cobertura",()=>{const r=reviewPrescription({},{});return r.canCertifySafety===false&&r.requiresProfessionalReview===true&&r.issues.some(i=>i.kind==="coverage");}),
  run("pharma_transfer_guard","Traslado de pauta inequívoca",()=>{const r={indication:"Prueba",presentation:"Presentación ficticia",route:"oral",dose:"1 comprimido",interval:"cada 8 horas",duration:"3 días",quantity:"9 comprimidos",maximum:"Prueba",exclusions:"Prueba",evidence:"https://example.com"};return !!exactMedication("Producto ficticio",r)&&exactMedication("Producto ficticio",{...r,dose:"1 a 2 comprimidos"})===null;}),
  run("pharma_issuance_guard","Confirmación de emisión",()=>parseRxDecision({fingerprint:"a".repeat(64),confirmed:false,reason:"",source:""})===null&&parseRxDecision({fingerprint:"a".repeat(64),confirmed:true,reason:"",source:""})!==null)
 ];
}
