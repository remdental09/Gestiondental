// Una respuesta a una escritura debe corresponder al destino solicitado.
// Comparar sólo IDs de destino. El ID de origen de una copia sí puede cambiar.
type Data=Record<string,unknown>;
const object=(value:unknown):Data|undefined=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Data:undefined;
const stableTargets:Record<string,readonly string[]>={
  move_app_appointment:["appointmentId"],cancel_app_appointment:["appointmentId"],
  set_appointment_status:["appointmentId"],send_appointment_email:["appointmentId"],
  move_agenda_event:["eventId"],cancel_agenda_event:["eventId"],
  update_reminder:["reminderId"],delete_reminder:["reminderId"],
  save_clinical_review:["reviewId"],amend_clinical_review:["reviewId"],
  revise_existing_evolution:["evolutionId"],remove_existing_evolution:["evolutionId"],
  edit_budget_draft:["draftId"],save_budget_draft:["draftId"],send_budget_email:["budgetId"],
  register_budget_payment:["budgetId"],complete_budget_treatment:["budgetId"],
  manage_patient_finance:["paymentId","budgetId","reviewId"],
  manage_specialty_record:["reviewId"],manage_clinic_operations:["reviewId"]
};

export function differentTarget(name:string,request:Data,reply:Data){
  const differs=(k:string)=>request[k]!=null&&reply[k]!=null&&request[k]!==reply[k];
  return differs("patientId")||Object.hasOwn(stableTargets,name)&&stableTargets[name].some(differs);
}
export function differentServerTarget(path:string,request:Data,reply:Data){
  if(path==="/api/live/action"){
    const args=object(request.args);
    return !!args&&differentTarget(String(request.name),args,reply);
  }
  return differentTarget("",request,reply);
}
const commits=["saved","created","deleted","removed","sent","emailed","emitted","updated","applied","registered","cancelledAppointment"];
const withoutProof=()=>JSON.stringify({ok:false,verified:false,uncertain:true,verificationUnavailable:true,
  message:"Falta comprobar el cambio. Conserva el trabajo y consulta el estado antes de volver a ejecutarlo."});

// La preparación, una pregunta o una solicitud de impresión no acreditan una escritura.
// La comprobación específica de correo y el guardado de presupuesto se aplican antes.
export function operationProof(name:string,args:Data,output:string,persistent:boolean){
  let data:Data|undefined;
  try{data=object(JSON.parse(output));}catch{return persistent?withoutProof():output;}
  if(!data)return persistent?withoutProof():output;
  const v=data;
  const claimed=commits.some(k=>v[k]===true);
  if((claimed||v.verified===true||v.prepared===true||v.ready===true)&&differentTarget(name,args,v))
    return JSON.stringify({ok:false,verified:false,uncertain:true,verificationFailed:true,reason:"target_mismatch",
      message:"El comprobante corresponde a otro destino. Consulta el estado sin repetir la acción."});
  if(!claimed)return output;
  const conflicting=v.error||v.blocked||v.verified===false||v.verificationUnavailable||v.verificationFailed||
    v.uncertain||v.partial||v.failed===true||v.done===false||v.success===false||v.ok===false||v.pending||
    v.inProgress||v.executed===false&&!v.previouslyVerified;
  if(conflicting)return JSON.stringify({...v,verified:false,uncertain:true,
    message:"Resultado incompleto. Comprueba el estado antes de continuar. No vuelvas a ejecutar la orden."});
  if(!persistent||v.verified===true||v.previouslyVerified===true||v.receiptVerified===true)return output;
  // Devolver los identificadores para la relectura, sin prestar voz de éxito al acuse.
  return JSON.stringify({...v,verified:false,verificationUnavailable:true,uncertain:true,
    message:"Se recibió un acuse sin verificación. Consulta el estado antes de anunciar el resultado. No repitas el cambio."});
}
