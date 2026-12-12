import {evaluateDrugSafety,classifyDrugFamilies,type PatientSafetyInput} from "./drug-safety.ts";
export const ASSESSMENT_VERSION="patient-screening-v1";
export type ReferenceQuery={drug:string;indication:string;presentation:string};
export type AssessmentIssue={kind:"major"|"scope"|"missing"|"precaution"|"manual";message:string};
export function parsePatientAssessment(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==4||!Number.isSafeInteger(r.patientId)||Number(r.patientId)<1)return null;
 const query={} as ReferenceQuery;
 for(const k of ["drug","indication","presentation"] as const){
  const v=r[k];if(typeof v!=="string"||!v.trim()||v.length>500)return null;query[k]=v.trim();
 }
 return {patientId:Number(r.patientId),query};
}
/** Cribado conservador, no adjudica indicación ni certifica adecuación. Las exclusiones textuales no son reglas ejecutables. */
export function assessPatientReference(principle:string,safety:PatientSafetyInput){
 const issues:AssessmentIssue[]=[];
 const add=(kind:AssessmentIssue["kind"],message:string)=>{if(!issues.some(i=>i.kind===kind&&i.message===message))issues.push({kind,message});};
 const age=safety.ageYears;
 if(typeof age!=="number"||!Number.isFinite(age)||age<0)add("missing","No se pudo determinar la edad.");
 else if(age<18)add("scope","La referencia registrada es para adultos; no aplica a menores.");
 if(!safety.anamnesis)add("missing","No hay anamnesis estructurada disponible.");
 else {
  if(!safety.anamnesis.pregnancy)add("missing","Embarazo y lactancia: estado no registrado; confirmar si corresponde.");
  else if(["embarazada","lactancia"].includes(safety.anamnesis.pregnancy))add("scope","Embarazo o lactancia registrados: revisar individualmente; la pauta adulta general no se da por aplicable.");
  if(!safety.anamnesis.anticoagulants)add("missing","Uso de anticoagulantes no confirmado en la anamnesis.");
  if(safety.anamnesis.conditions.some(c=>["renal","hepatitis"].includes(c)))add("scope","Antecedente renal o hepático registrado: verificar función y ajuste individual.");
 }
 if(!classifyDrugFamilies(principle).size)add("missing","El motor no reconoce con certeza la familia del principio activo.");
 const check=evaluateDrugSafety(principle,safety);
 if(check.estadoRegistro.alergias==="sin_registrar")add("missing","Alergias sin registrar; no equivale a negarlas.");
 if(check.estadoRegistro.medicamentos==="sin_registrar")add("missing","Medicamentos habituales sin registrar; no equivale a negarlos.");
 for(const a of check.alertas){
  if(a.categoria==="registro")continue;
  add(a.nivel==="contraindicado"||a.nivel==="interaccion_mayor"?"major":a.nivel==="aviso_registro"?"missing":"precaution",a.motivo);
 }
 add("manual","El profesional debe confirmar la indicación, las exclusiones de la pauta, antecedentes actuales, función renal/hepática, presentación y otros medicamentos de la receta. El sistema no comprueba automáticamente todas esas condiciones.");
 const status=issues.some(i=>i.kind==="major")?"major_alert":issues.some(i=>i.kind==="scope")?"outside_scope":issues.some(i=>i.kind==="missing")?"missing_information":issues.some(i=>i.kind==="precaution")?"precautions_detected":"manual_review_required";
 return {version:ASSESSMENT_VERSION,status,issues,proposalAllowed:false as const,canCertifySafety:false as const,requiresProfessionalReview:true as const};
}
