/** Diagnóstico sin datos clínicos: solo etiquetas fijas, resultado y duración. */
export const diagnosticGroups = {
  dictation:["structure_clinical_evolution","get_clinical_review_plan","save_clinical_review","get_clinical_review_status","amend_clinical_review","revise_existing_evolution"],
  chart:["mark_teeth","get_dental_chart","set_tooth_status","set_tooth_surface"],
  periodontal:["save_periodontal_exam"],
  agenda:["list_agenda","get_appointment_availability","create_appointment","move_app_appointment","cancel_app_appointment","cancel_agenda_event","move_agenda_event","set_appointment_status","list_app_appointments"],
  images:["list_patient_images","list_received_imaging","open_received_file","review_patient_image"],
  records:["find_patient","get_patient_record","list_patient_evolutions","get_evolution"],
  specialists:["structure_patient_anamnesis","structure_document_dictation","consult_clinical_catalog","consult_dental_knowledge"],
  navigation:["open_patient_record","open_section","open_agenda_date","shift_agenda"],
  budget:["make_budget","open_budget_draft","get_budget_draft","resume_budget_draft","edit_budget_draft","validate_budget_draft","get_budget_operation_status","save_budget_draft"],
} as const;
export type DiagnosticGroup=keyof typeof diagnosticGroups;
export type DiagnosticOutcome="observed"|"verified"|"waiting"|"partial"|"failed"|"conflict"|"unverified";
export type DiagnosticRow={id:string;label:string;status:"ok"|"warning"|"error"|"untested";detail:string;ms?:number};
export type DiagnosticSample={group:DiagnosticGroup;outcome:DiagnosticOutcome;ms:number};
const writes=new Set(["save_clinical_review","revise_existing_evolution","mark_teeth","set_tooth_status","set_tooth_surface","save_periodontal_exam","create_appointment","move_app_appointment","cancel_app_appointment","cancel_agenda_event","move_agenda_event","save_budget_draft","make_budget"]);
export function diagnosticSample(tool:string,output:string,elapsed:number):DiagnosticSample|null {
  const group=(Object.keys(diagnosticGroups) as DiagnosticGroup[]).find(key=>(diagnosticGroups[key] as readonly string[]).includes(tool));
  if(!group)return null;
  let v:Record<string,unknown>={};
  try{const p=JSON.parse(output);if(p&&typeof p==="object"&&!Array.isArray(p))v=p;}catch{/* no texto almacenado */}
  let outcome:DiagnosticOutcome="unverified";
  if(group==="budget"&&tool==="save_budget_draft"){
    if(v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.needsChoice===true||v.needsPriceDecision===true||v.pending===true||v.cancelled===true&&v.saved!==true)outcome="waiting";
    else if(v.saved===true&&v.verified===true)outcome="verified";
    else if(v.uncertain===true||v.saved===true)outcome="unverified";
    else if(v.ok===false||v.saved===false||typeof v.error==="string")outcome="failed";
  }
  // El armado en un paso responde con una pregunta cuando falta un dato: eso es espera, no falla.
  else if(tool==="make_budget"&&v.saved===true)outcome=v.verified===true?"verified":"unverified";
  else if(tool==="make_budget"&&(v.needsPriceDecision===true||v.conflict===true))outcome="waiting";
  else if(group==="budget"&&v.ok===true)outcome="observed";
  else if(group==="budget"&&v.ok===false)outcome=v.needsChoice===true?"waiting":"failed";
  else if((v.cancelled===true&&v.saved!==true)||v.needsVoiceConfirmation===true||v.needsConfirmation===true||v.inProgress===true||v.prepared===true||v.ready===true||typeof v.nextQuestion==="string")outcome="waiting";
  else if((v.saved===true&&v.verificationFailed===true)||(v.verified===true&&v.saved===false&&writes.has(tool))||(v.analyzed===true&&v.retrieved!==true))outcome="conflict";
  else if(v.partial===true)outcome="partial";
  else if(typeof v.error==="string"||v.updated===false||v.prepared===false||v.shown===false||v.retrieved===false||v.verificationFailed===true||v.done===false||(writes.has(tool)&&v.saved===false))outcome="failed";
  else if(v.verified===true&&v.saved===true)outcome="verified";
  else if(writes.has(tool))outcome="unverified";
  else if(v.retrieved===true||v.found===true||v.shown===true||v.done===true||v.analyzed===true)outcome="observed";
  const ms=Number.isFinite(elapsed)?Math.max(0,Math.min(300000,Math.round(elapsed))):0;
  return {group,outcome,ms};
}
export function appendDiagnosticSample(samples:DiagnosticSample[],sample:DiagnosticSample|null):DiagnosticSample[]{
  return sample?[...samples.slice(-99),sample]:samples;
}
export function summarizeDiagnosticSamples(samples:DiagnosticSample[]){
  return (Object.keys(diagnosticGroups) as DiagnosticGroup[]).map(group=>{
    const list=samples.filter(x=>x.group===group);
    return {group,count:list.length,meanMs:list.length?Math.round(list.reduce((sum,x)=>sum+x.ms,0)/list.length):0,
      failures:list.filter(x=>x.outcome==="failed").length,conflicts:list.filter(x=>x.outcome==="conflict").length,
      partial:list.filter(x=>x.outcome==="partial").length,unverified:list.filter(x=>x.outcome==="unverified").length,
      verified:list.filter(x=>x.outcome==="verified").length};
  });
}
export function catalogDiagnostics(names:string[]):DiagnosticRow[]{
  const set=new Set(names);
  return (Object.keys(diagnosticGroups) as DiagnosticGroup[]).map(group=>{
    const missing=diagnosticGroups[group].filter(name=>!set.has(name));
    return {id:group,label:group,status:missing.length?"error":"ok",detail:missing.length?"Faltan herramientas: "+missing.join(", "):"Herramientas registradas. No prueba su ejecución clínica."};
  });
}

/** Vista pública: proyección cerrada, sin nombres internos, mensajes originales ni latencias. */
export type BasicDiagnosticRow={id:string;label:string;status:DiagnosticRow["status"];detail:string};
export function basicDiagnostics(rows:DiagnosticRow[]):BasicDiagnosticRow[]{
  const map=new Map(rows.map(row=>[row.id,row.status]));
  const result:BasicDiagnosticRow[]=[];
  const group=(id:string,label:string,ids:string[],ok:string)=>{
    const statuses=ids.map(key=>map.get(key));
    const status=statuses.includes("error")?"error":statuses.every(value=>value==="ok")?"ok":"warning";
    result.push({id,label,status,detail:status==="error"?"Hay un problema. Si persiste, informa a soporte.":status==="ok"?ok:"Falta comprobar el servicio en uso real."});
  };
  group("service","Servicio de Niza",["live","orchestrator","db","catalog"],"Comprobación básica superada.");
  group("clinical","Ficha clínica",["dictation","chart","periodontal","records","specialists"],"Herramientas disponibles; comprueba las acciones al utilizarlas.");
  if(rows.some(row=>row.id==="pharma_clinical_validation"))group("pharmacology","Farmacología y recetas",["pharma_catalog","pharmacology_validation_events","pharmacology_regimens","prescription_review_receipts","pharma_reference_guard","pharma_review_guard","pharma_transfer_guard","pharma_issuance_guard","pharma_clinical_validation"],"Comprobación técnica superada; no certifica seguridad clínica.");
  group("agenda","Agenda",["agenda"],"Herramientas disponibles; comprueba las citas al utilizarlas.");
  if(rows.some(row=>row.id==="budget"))group("budget","Presupuestos",["budget"],"Herramientas registradas; comprueba el guardado al utilizarlas.");
  group("images","Imágenes",["r2","images"],"Herramientas disponibles; comprueba la carga al abrirlas.");
  result.push({id:"calendar",label:"Sincronización de agenda",status:"untested",detail:"La sincronización requiere verificar una cita; este diagnóstico no modifica citas."});
  return result;
}
export function diagnosticView(rows:DiagnosticRow[],developer:boolean){
  return developer ? {mode:"developer" as const,rows,basic:basicDiagnostics(rows)} : {mode:"user" as const,rows:basicDiagnostics(rows)};
}
