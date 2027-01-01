// Diccionario cerrado: solo se transmite qué condición falló, nunca texto, IDs,
// turnos numéricos, tokens, argumentos ni contenido de la revisión.
export const reviewGateReasons = {
  review_reader_busy:"El revisor ya está procesando otra operación",
  review_reader_absent:"La ficha no tiene un revisor activo",
  review_reader_unready:"La revisión dejó de estar lista",
  review_reader_session:"Cambió la sesión o la ficha del revisor",
  review_read_failed:"No se pudo releer la ficha antes de guardar",
  review_read_scope:"La relectura no confirmó al mismo profesional y espacio",
  review_read_patient:"La ficha no aparece en la relectura",
  review_read_chart:"El odontograma cambió durante la revisión",
  review_read_history:"Los antecedentes cambiaron durante la revisión",
  review_read_allergies:"Las alergias cambiaron durante la revisión",
  review_commit_turn:"La orden perdió vigencia antes de escribir",
  review_commit_audio:"La sesión de audio recuperado dejó de estar disponible",
  review_commit_text:"La respuesta cambió antes de escribir",
  review_commit_receipt:"El revisor no devolvió un comprobante final",
  review_commit_failed:"El revisor informó un fallo de guardado",
  review_commit_uncertain:"No se pudo verificar la escritura de la evolución",
  review_offer_missing:"No existe una propuesta pendiente",
  review_offer_replaced:"La propuesta pendiente fue reemplazada durante la espera",
  review_tool_mismatch:"La herramienta no corresponde a la propuesta",
  review_scope_changed:"Cambió el contexto de la propuesta",
  review_provider_stale:"Live respondió a otra intervención",
  review_turn_stale:"El turno capturado por el ejecutor dejó de estar vigente",
  review_reply_window:"La respuesta llegó fuera de la ventana de la pregunta",
  review_turn_before:"La respuesta corresponde a un turno anterior a la pregunta",
  review_turn_same:"La respuesta sigue en el mismo turno que la pregunta",
  review_turn_after:"La respuesta no pertenece al turno siguiente a la pregunta",
  review_turn_current:"La respuesta no coincide con el turno vigente del coordinador",
  review_confirmation_missing:"La llamada no incluye el identificador de confirmación exigido",
  review_confirmation_wrong:"El identificador de confirmación no coincide con la propuesta",
  review_permission_expired:"Venció el permiso pendiente",
  review_permission_absent:"El permiso ya no está disponible (revocado, consumido o eliminado)",
  review_permission_key:"El permiso no corresponde a los argumentos de la operación",
  review_patient_missing:"Falta identificar explícitamente la ficha",
  review_patient_mismatch:"La ficha de la llamada no corresponde a la propuesta",
  review_id_missing:"Falta identificar la propuesta",
  review_id_mismatch:"El identificador de la propuesta no coincide",
  review_revision_missing:"Falta la revisión de la propuesta",
  review_revision_mismatch:"Cambió la revisión de la propuesta",
  review_args_mismatch:"Otros argumentos de la llamada no coinciden con la propuesta",
  review_model_answer:"La llamada incluye una respuesta añadida por el modelo",
  review_declined:"El profesional expresó una negativa o aplazamiento",
  review_fresh_input:"Hay otra intervención de voz aún sin resolver",
  review_final_missing:"No está disponible el final de la respuesta en el momento de validar",
  review_empty_reply:"La respuesta no contiene palabras",
  review_reply_limit:"La respuesta alcanza el límite de longitud",
  review_reply_question:"La respuesta es una pregunta y no una orden",
  review_reply_not_affirmative:"La respuesta no satisface el criterio de afirmación de esta validación",
  review_recovered_scope:"El contexto del audio recuperado ya no es el vigente",
  review_screen_target:"La ficha explícita o la ficha activa cambió antes del guardado",
  review_order_binding:"La orden y el permiso asociado no coinciden",
} as const;
export type ReviewGateReason=keyof typeof reviewGateReasons;
export type ReviewGateAudit=(reason:ReviewGateReason)=>void;
export const reviewGateStages={
  review_read_retry:"Segundo intento de relectura tras una interrupción",
  review_pre_read:"Relectura previa de la ficha",
  review_commit_check:"Vigencia de la orden después de releer",
  review_gate_late:"Validación 1 · Respuesta posterior a la pregunta",
  review_gate_recovered:"Validación 2 · Autoridad de la transcripción recuperada",
  review_gate_order:"Validación 3 · Orden vinculada a la propuesta vigente",
  review_input_final:"Final de voz disponible al validar",
  review_input_partial:"Final de voz no disponible al validar",
  review_input_fresh:"Otra intervención sin resolver al validar",
} as const;
export type ReviewGate="review_gate_late"|"review_gate_recovered"|"review_gate_order";
type GatePoint=ReviewGateReason|keyof typeof reviewGateStages;
// El motivo preciso debe preceder al punto de bloqueo genérico en el informe.
export function reportReviewGate(observe:(stage:GatePoint,code:"ok"|"blocked"|"waiting",ms?:number)=>void,
  gate:ReviewGate,reason:ReviewGateReason|undefined,final:boolean,fresh:boolean,ms=0){
  if(reason)observe(reason,"blocked");
  observe(gate,reason?"blocked":"ok",ms);
  observe(fresh?"review_input_fresh":final?"review_input_final":"review_input_partial",final&&!fresh?"ok":"waiting");
}

// Un parcial estable es apoyo para la orden directa. Nunca concede permiso.
export function pendingClinicalSpeech(name:string,final:boolean,fresh:boolean,quiet:boolean,contradicted:boolean){
  return (name==="save_clinical_review"||name==="mark_teeth")&&
    (contradicted||fresh||!final&&!quiet);
}
