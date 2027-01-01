import type {Operation} from "./niza-operations.ts";

// Una incidencia elige una prueba del repositorio, nunca una acción ni un permiso.
// Los códigos son los únicos datos nuevos que viajan en el informe técnico.
export const lessonPlans={
 stop:{test:"niza-detente-control-humano",check:"Interrumpir antes de ejecutar. Comprobar que se respeta la pausa o negativa."},
 access:{test:"role-policy",check:"Comprobar el rol y el alcance con acceso permitido y denegado. Conservar la restricción."},
 scope:{test:"niza-coordination-all",check:"Cambiar ficha, turno o revisión antes de ejecutar. Comprobar que se descarta la orden anterior."},
 confirmation:{test:"niza-coordination-all",check:"Contrastar una respuesta válida con una corrección, una negativa tardía y una propuesta distinta."},
 transcript:{test:"niza-transcript-recovery-cross-platform",check:"Probar voz parcial, solape y cierre tardío sin atribuir palabras al canal."},
 edit:{test:"niza-edicion-vigente",check:"Corregir la propuesta vigente y variar un dato. Comprobar que se conserva el resto y se pide solo lo que falta."},
 repeat:{test:"niza-incident",check:"Repetir la solicitud en un turno y en turnos distintos. Comprobar que se distingue una corrección de un duplicado."},
 delivery:{test:"niza-simulation",check:"Simular aceptación y pérdida del acuse. Comprobar un solo envío y que el resultado incierto se informa como tal."},
 verification:{test:"niza-verificacion",check:"Contrastar un resultado verificado con una respuesta sin evidencia y una relectura contradictoria."},
 engine:{test:"niza-motores",check:"Verificar el motor activo, su cambio y el rechazo de herramientas ajenas a su ámbito."},
 view:{test:"niza-ui-diagnosis",check:"Cambiar la vista y cubrir el control. Comprobar el destino antes de actuar y el efecto visible después."},
 connection:{test:"niza-recovery",check:"Simular un corte antes y después de la operación. Verificar el estado sin repetir escrituras."},
 intent:{test:"niza-intent",check:"Contrastar cada paso solicitado con sus acciones y resultados, incluidas las omisiones."},
 evidence:{test:"niza-incident",check:"Aislar el primer paso sin evidencia y compararlo con una ejecución verificada del mismo canal."},
} as const;
export type LessonId=keyof typeof lessonPlans;

// Se clasifica la comprobación pendiente, no la causa ni el sentido de la voz.
export function incidentLesson({signal,result,mode,stages}:Pick<Operation,"signal"|"result"|"mode">&{stages:readonly string[]}):LessonId{
 const codes=new Set<string>([signal]);
 for(const s of stages){
   const [stage,code]=s.split(".");
   if(code==="blocked"||code==="failed")codes.add(stage);
 }
 const failed=(...names:string[])=>names.some(name=>codes.has(name));
 if(failed("human_stop","record_stop","review_declined","order_declined","screen_pause","record_pause"))return "stop";
 if(failed("permission","intake_role","record_access","agenda_permission","authorization","ui_restricted","mail_auth"))return "access";
 if(failed("patient_mismatch","review_patient_mismatch","review_scope_changed","review_revision_mismatch","stale_turn","conflict","context_change","revision","recipient_changed"))return "scope";
 if(failed("review_final_missing","causal_final_required","review_empty_reply","review_fresh_input","confirmation_incomplete","audio"))
   return mode==="text"?"confirmation":"transcript";
 if(failed("confirmation_mismatch","order_reply","order_proposal")||[...codes].some(s=>/^review_(?:reply|offer|order|permission|confirmation|turn|tool|args|id|model)/.test(s)))return "confirmation";
 if(result==="repeat_question"||failed("same_turn_retry","duplicate","intent_question","edit_step_closed"))return "repeat";
 if(result==="mail_failed"||result==="mail_unknown"||failed("receipt","mail_ack","mail_rejected","provider","appointment_submit"))return "delivery";
 if(["mismatch","unverified","unsupported_claim"].includes(result)||failed("readback","intent_receipt","edit_step_uncertain","review_commit_uncertain","post_read"))return "verification";
 if(result==="correction"||signal.startsWith("edit_")||failed("edit_incomplete","content","draft","incomplete","doc_incomplete","validation"))return "edit";
 if(signal.startsWith("engine_")||failed("motor","record_engine"))return "engine";
 if(signal.startsWith("ui_")||result==="rescue_timeout")return "view";
 if(failed("offline","server","connection","exception","timeout","invalid_response"))return "connection";
 if(signal.startsWith("intent_")||["unkept","omitted","different_action","abandoned"].includes(result))return "intent";
 return "evidence";
}

// Solo estas dos propuestas tienen un parche aislado. Una prueba adicional no
// amplía la autorización para generar cambios ni publicar.
export const repairs={
  "budget-status-loop":{
    proposal:"Cortar consultas repetidas del mismo turno de guardado. Con un único borrador de la ficha activa indicar el guardado por ID y revisión. Si falta identidad, pedir aclaración.",
    regression:"Tres consultas en la misma orden deben producir una lectura y una indicación concreta. Una consulta normal sigue siendo de lectura.",
  },
  "budget-missing-name":{
    proposal:"Conservar el rechazo y el borrador. Preguntar el nombre de la prestación indicada antes de editar o volver a guardar.",
    regression:"Ante una fila sin nombre devolver una pregunta para esa fila, sin reintentar, inventar datos ni declarar éxito.",
  }
} as const;
export type Repair=keyof typeof repairs;
export function matchRepair(p:{tool:string;result:string;signal:string;reason?:unknown;stages?:unknown}):Repair|null{
  if(!Array.isArray(p.stages)||p.stages.length>32||!p.stages.every(s=>typeof s==="string"))return null;
  const s=p.stages as string[];
  if(p.tool==="intent_review"&&p.result==="omitted"&&p.signal==="intent_missing"&&
    s.includes("want_save_budget.failed")&&s.filter(v=>v==="assist_get_budget_operation_status.ok").length>=3&&
    !s.some(v=>v.startsWith("link_")||v.startsWith("multiple_")||v.startsWith("voice_overflow")||v.startsWith("voice_missing")||v.startsWith("voice_partial")||
      v.startsWith("want_")&&v!=="want_save_budget.failed"))return "budget-status-loop";
  if(p.tool==="save_budget_draft"&&p.result==="failed"&&p.signal==="content"&&p.reason==="missing_name"&&
    s.includes("write.failed")&&s.includes("content.blocked")&&!s.includes("write.ok"))return "budget-missing-name";
  return null;
}
