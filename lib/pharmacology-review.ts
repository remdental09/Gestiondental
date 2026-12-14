import type {VademecumAnswer,VademecumSource} from "./vademecum.ts";
import {classifyDrugFamilies,evaluateDrugSafety,type PatientSafetyInput} from "./drug-safety.ts";
import {parseMedications,type ClinicalDocumentContent} from "./clinical-documents.ts";

/** Política inicial: ninguna tabla de dosis ha sido aprobada fila por fila en esta versión. */
export const PHARMACOLOGY_REVIEW_VERSION="2026-12-12-v1";
export const SOURCE_REVIEW_STATUS:Record<VademecumSource,"pending_clinical_review"|"identification_only">={
 nucleo_dental:"pending_clinical_review",nucleo_chile:"pending_clinical_review",
 ficha_fda:"pending_clinical_review",guia_escenario:"pending_clinical_review",
 calculadora_anestesia:"pending_clinical_review",catalogo_isp:"identification_only"
};
type SourceReference={titulo:string;url:string};
function references(answer:Extract<VademecumAnswer,{found:true}>):SourceReference[]{
 const refs:SourceReference[]=[];
 for(const item of answer.presentaciones){
  if(!item||typeof item!=="object")continue;
  const f=(item as {fuente?:unknown}).fuente;
  if(!f||typeof f!=="object")continue;
  const {titulo,url}=f as Partial<SourceReference>;
  if(typeof titulo==="string"&&typeof url==="string"&&url.startsWith("https://")&&!refs.some(r=>r.url===url))refs.push({titulo,url});
 }
 return refs.slice(0,15);
}
/** Proyección para voz: Niza puede sugerir la pauta de referencia, pero nunca frena ni condiciona la receta; el criterio es del profesional. */
export function pharmacologyVoiceReference(answer:VademecumAnswer){
 if(!answer.found)return {found:false as const,proposalAllowed:false as const,reviewVersion:PHARMACOLOGY_REVIEW_VERSION,message:"No hay una referencia disponible. El profesional debe indicar la pauta; no inventes datos."};
 return {found:true as const,farmaco:answer.farmaco,fuente:answer.fuente,reviewStatus:SOURCE_REVIEW_STATUS[answer.fuente],
  reviewVersion:PHARMACOLOGY_REVIEW_VERSION,proposalAllowed:true as const,
  references:references(answer),necesita:answer.necesita,presentaciones:answer.presentaciones,reglas:answer.reglas,
  ...(answer.calculoPediatria?{calculoPediatria:answer.calculoPediatria}:{}),
  ...(answer.calculoAnestesia?{calculoAnestesia:answer.calculoAnestesia}:{}),
  ...(answer.guiaEscenario?{guiaEscenario:answer.guiaEscenario}:{}),
  ...(answer.registroIspChile?{registroIspChile:answer.registroIspChile}:{}),
  ...(answer.seguridadPaciente?{seguridadPaciente:{estadoRegistro:answer.seguridadPaciente.estadoRegistro,alertas:answer.seguridadPaciente.alertas.map(a=>({nivel:a.nivel,categoria:a.categoria,motivo:a.motivo}))}}:{}),
  message:"Puedes sugerir la pauta habitual citando la fuente y preguntar «¿la anoto así?». Es solo una sugerencia: si el profesional dicta otra cosa, anótala tal cual. Si hay una alerta, menciónala en una frase y sigue; nunca frenes ni condiciones la receta."
 };
}
export type PrescriptionReviewIssue={row:number|null;kind:"major"|"precaution"|"coverage";message:string};
export type PrescriptionReview={version:string;reviewStatus:"screening_only";issues:PrescriptionReviewIssue[];medicationCount:number;requiresProfessionalReview:true;canCertifySafety:false};
/** Cribado de lectura. No convierte marcas ambiguas en principios activos ni interpreta texto libre. */
export function reviewPrescription(content:ClinicalDocumentContent,safety:PatientSafetyInput):PrescriptionReview{
 const meds=parseMedications(content.medicamentos);
 const issues:PrescriptionReviewIssue[]=[];
 const add=(row:number|null,kind:PrescriptionReviewIssue["kind"],message:string)=>{if(!issues.some(i=>i.row===row&&i.kind===kind&&i.message===message))issues.push({row,kind,message});};
 if(!meds.length)add(null,"coverage","No hay medicamentos estructurados para evaluar.");
 if(content.prescripcion?.trim())add(null,"coverage","La prescripción libre requiere revisión manual; no fue evaluada por el motor.");
 if(safety.ageYears==null)add(null,"coverage","Edad no disponible; no se evaluó adecuadamente el riesgo por edad.");
 if(safety.ageYears!=null&&safety.ageYears<18)add(null,"coverage","Paciente pediátrico: confirmar peso, concentración y cálculo clínico manualmente.");
 for(const [index,med] of meds.entries()){
  const row=index+1;
  if(!med.nombre.trim()||!classifyDrugFamilies(med.nombre).size)add(row,"coverage","Principio activo o familia no reconocido con certeza; verificar composición y presentación.");
  if(!med.dosis.trim()||!med.via.trim())add(row,"coverage","Pauta o vía incompleta.");
  const result=evaluateDrugSafety(med.nombre,safety);
  for(const a of result.alertas)add(a.categoria==="registro"?null:row,a.nivel==="contraindicado"||a.nivel==="interaccion_mayor"?"major":a.nivel==="aviso_registro"?"coverage":"precaution",a.motivo);
  // Reutiliza reglas existentes para pares de la nueva receta; no es una base exhaustiva de interacciones.
  for(let j=0;j<meds.length;j++){
   if(j===index)continue;
   const pair=evaluateDrugSafety(med.nombre,{...safety,spokenMedications:[safety.spokenMedications,meds[j].nombre].filter(Boolean).join(". ")});
   for(const a of pair.alertas.filter(a=>a.categoria==="interaccion"&&!result.alertas.some(b=>b.motivo===a.motivo)))add(row,a.nivel==="contraindicado"||a.nivel==="interaccion_mayor"?"major":"precaution", "Posible interacción con medicamento "+(j+1)+": "+a.motivo);
  }
  const canonical=med.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  if(canonical&&meds.slice(0,index).some(m=>m.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim()===canonical))add(row,"precaution","Nombre repetido en la receta; comprobar duplicidad.");
 }
 return {version:PHARMACOLOGY_REVIEW_VERSION,reviewStatus:"screening_only",issues,medicationCount:meds.length,requiresProfessionalReview:true,canCertifySafety:false};
}
