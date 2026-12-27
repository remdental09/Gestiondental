/** Solo se filtran herramientas clínicas especializadas. Lo compartido, lo nuevo
 * y la navegación permanecen disponibles. Esto nunca concede permisos. */
export const areaTools={
 evolucion:["list_patient_evolutions","get_evolution","find_evolutions_by_date","append_clinical_evolution","structure_clinical_evolution","get_clinical_review_plan","save_clinical_review","get_clinical_review_status","amend_clinical_review","get_evolution_guide","get_current_evolution_draft","save_reviewed_evolution","revise_current_draft","revise_existing_evolution","remove_existing_evolution","get_dental_chart","mark_teeth","set_tooth_status","set_tooth_surface","list_budget_treatments"],
 odontograma:["get_dental_chart","set_tooth_status","set_tooth_surface","mark_teeth","save_periodontal_exam","manage_periodontal_reading","manage_implant_record","list_budget_treatments",
  // Evolución y odontograma se piden juntos (27-dic-2026, Luis): con solo el odontograma cargado, el único «guardar» era el periodontal.
  "get_clinical_review_plan","save_clinical_review","get_clinical_review_status","amend_clinical_review"],
 documentos:["structure_document_dictation","consult_vademecum","consult_reviewed_regimen","assess_reviewed_regimen","list_patient_evolutions","get_evolution"],
 imagenes:["upload_patient_image","manage_patient_image","list_patient_images","list_received_imaging","list_received_medical","review_patient_image","get_dental_chart"],
 ficha:["structure_patient_anamnesis","consult_specialty_record","manage_specialty_record","manage_implant_record","list_patient_evolutions","get_evolution","get_dental_chart"],
};
export type ClinicalArea=keyof typeof areaTools;
export const clinicalAreas=Object.keys(areaTools) as ClinicalArea[];
export const validArea=(value:unknown):value is ClinicalArea=>typeof value==="string"&&Object.hasOwn(areaTools,value);
const specialized=new Set(Object.values(areaTools).flat());
export const belongsToArea=(name:string,area?:ClinicalArea)=>!area||!specialized.has(name)||areaTools[area].includes(name);
export const areaForTool=(name:string)=>clinicalAreas.find(a=>areaTools[a].includes(name));
const cues:Record<ClinicalArea,RegExp>={
 evolucion:/\b(?:evoluci\w*|anota|hoy le hice|dicta(?:do|r)?|relato|nota clinica)\b/,
 odontograma:/\b(?:odontograma|periodont\w*|sondaje|pieza|diente|molar|caries|obturaci\w*|superficie)\b/,
 documentos:/\b(?:recet\w*|certificado\w*|consentimiento\w*|farmac\w*|dosis|medicamento\w*|antibiotico\w*|vademecum|orden medica)\b/,
 imagenes:/\b(?:radiograf\w*|tomograf\w*|imagenes|imagen|fotos?|fotograf\w*|panoramic[ao]|periapical\w*|rx|cbct|examenes)\b/,
 ficha:/\b(?:anamnesis|alergias?|antecedentes|implante\w*|ortodoncia|endodoncia|especialidad\w*)\b/,
};
export function clinicalAreaForOrder(order:string,continuation=false):ClinicalArea|undefined{
 const text=order.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 const matches=clinicalAreas.filter(a=>cues[a].test(text));
 if(continuation&&!matches.includes("evolucion"))matches.push("evolucion");
 if(!matches.length&&/\bficha\b/.test(text))return "ficha";
 // Varias áreas: mantener el conjunto clínico completo.
 return matches.length===1?matches[0]:undefined;
}
