// Solo motivos generados por la validación, sin texto del paciente ni de la prestación.
const fixed={
  view_not_requested:"El borrador se conserva. No se reconoció una solicitud vigente para mostrarlo.",
  editor_not_visible:"El editor no quedó visible en primer plano.",
  other_window_open:"Otro formulario o una operación en curso impide mostrar el borrador.",
  preview_open:"Una vista previa de PDF impide mostrar el borrador.",
  preview_missing:"No se identificó la ventana del PDF solicitado.",
  preview_still_open:"El PDF continúa en pantalla después de solicitar el cierre.",
  budget_not_loaded:"El presupuesto original aún no está en la ficha visible.",
  identity:"No se pudo vincular el editor al contexto de la ficha.",
  empty_items:"Agrega al menos una prestación.",
  missing_title:"Falta el nombre del presupuesto.",
  invalid_revision:"Revisión inválida.",
  missing_draft:"Ese borrador no existe o no pertenece a tu cuenta en esta clínica.",
  patient_mismatch:"Ese borrador pertenece a otra ficha. No se cambió nada.",
  draft_discarded:"Ese borrador fue descartado. No se guardó nada.",
  permission:"Tu rol no permite acceder a Presupuestos en esta clínica.",
  creation_key:"Falta una clave segura de guardado. Actualiza la aplicación antes de crear el presupuesto.",
  plan_invalid:"Revisa el nombre del plan y cada prestación, su fase, valor y descuento.",
  alternative_invalid:"Un presupuesto creado desde prestaciones no puede ser una alternativa.",
  request_patient:"Esta solicitud corresponde a otra ficha.",
  request_cancelled:"Esta solicitud fue cancelada. Inicia un nuevo guardado.",
  parent_invalid:"Plan principal inválido.",
  parent_missing:"Plan principal no encontrado en esta ficha.",
  parent_alternative:"Una alternativa debe vincularse a un plan principal.",
  parent_paid:"No se pueden crear alternativas después de registrar abonos en el plan principal.",
  alternatives_limit:"Este plan ya tiene el máximo de 12 alternativas.",
  parent_changed:"El plan principal, sus abonos o alternativas cambiaron. Actualiza la ficha antes de crear otra alternativa.",
  budget_not_found:"Presupuesto no encontrado.",
  version_changed:"El presupuesto cambió desde que lo abriste. Revisa la versión actual antes de guardar.",
  history_protected:"No se puede cambiar ni borrar la identidad o historial de una prestación iniciada o realizada desde el editor de presupuesto. Conserva su historial; puedes modificar precio y etapa.",
  paid_rows:"Este plan tiene abonos. Para conservar sus asignaciones, mantén las prestaciones originales en su posición; puedes editar precios y etapas o agregar prestaciones al final.",
  below_paid:"El total del plan no puede quedar por debajo de los pagos ya registrados. Revisa los abonos antes de reducirlo.",
  payments_changed:"El presupuesto o sus abonos cambiaron durante el guardado. Revisa la versión actual.",
  login:"Inicia sesión para guardar.",
  origin:"Origen no permitido.",
  request_invalid:"Solicitud inválida.",
  scope_changed:"El espacio de origen no coincide. Actualiza la ficha antes de guardar.",
  select_patient:"Selecciona un paciente válido.",
  patient_missing:"Paciente no encontrado.",
  author:"Este presupuesto lo armó otro profesional: solo él o el dueño de la clínica pueden modificarlo.",
  role:"Tu rol en esta clínica no permite esta acción. Pídeselo al dentista a cargo.",
  save_context_changed:"Cambió la sesión o la ficha. El borrador se conserva; confirma el contexto antes de guardar.",
  editor_unavailable:"El ejecutor de presupuestos no está disponible.",
  draft_identity_invalid:"La referencia del borrador o del paciente no es válida.",
  choose_patient:"Identifica el borrador y su paciente antes de guardar.",
  draft_response_invalid:"SpeakDent devolvió un borrador sin identidad o revisión verificable. No se guardó nada.",
  identity_mismatch:"La identidad devuelta no coincide con el borrador solicitado. No se guardó nada.",
  stale_revision:"El borrador cambió. Revisa su versión actual antes de guardar.",
  wait_order:"Espera una orden expresa para guardar.",
  save_intent_required:"El borrador sigue preparado. Para guardarlo, pide «guárdalo» o confirma la pregunta de guardado.",
  draft_identity_required:"Identifica el paciente o borrador exacto antes de guardar el presupuesto solicitado.",
  order_changed:"Cambió la orden de guardado. El borrador se conserva; indica si deseas guardarlo.",
  request_origin:"La solicitud de guardado no superó la validación de origen o formato. Actualiza SpeakDent e inténtalo nuevamente.",
  authentication:"La sesión de SpeakDent expiró. Inicia sesión nuevamente; el borrador se conserva.",
  prepare_permission:"Tu rol no permite preparar presupuestos en esta clínica.",
  too_large:"Solicitud demasiado extensa.",
  invalid_operation:"Operación inválida.",
  database:"Base de datos no disponible.",
  patient_unavailable:"La ficha de ese borrador ya no está disponible en esta clínica.",
  invalid_patient:"Ficha inválida.",
  inaccessible:"Esa ficha no existe en esta clínica o no tienes acceso.",
  identify_patient:"Identifica al paciente antes de preparar el presupuesto.",
  absent_source:"Ese presupuesto no existe en esta ficha.",
  edit_permission:"Solo quien armó ese presupuesto, o el titular o administrador, puede modificarlo.",
  invalid_folio:"Folio inválido.",
  unavailable_operation:"Operación de borrador no disponible.",
  compose_missing_revision:"Faltó la versión de la fila del presupuesto.",
  compose_different_revision:"La versión recibida no coincide con el borrador.",
  compose_conflict:"El borrador cambió. No se modificó nada: ubica la fila en rows y repite con esta revision.",
  draft_exists:"Este presupuesto ya tiene un borrador de Niza con cambios sin guardar. Para no perder nada, cierra el editor y pide «muéstrame el borrador», o descarta uno de los dos.",
  editor_changed:"Cambió el editor de presupuesto. No se guardó nada; vuelve a indicar qué borrador quieres guardar.",
  operation_unknown:"Operación de presupuesto no disponible.",
  authorized_patient:"Identifica al paciente autorizado antes de preparar el presupuesto.",
  conversation_changed:"La conversación cambió. No se hizo nada.",
  editor_missing:"Editor de presupuestos no disponible.",
  already_processed:"Ya se procesó una orden de guardado en este turno. Identifica el otro borrador en una nueva orden.",
  different_patients:"El borrador recordado y la ficha abierta son de pacientes distintos. Identifica cuál deseas guardar.",
  edit_conflict:"El borrador cambió desde la revisión que usaste (otra edición, otro canal o el editor). No se aplicó el cambio: usa la revisión actual y repite solo lo pendiente.",
  missing_notes:"Faltan las observaciones.",
  history:"No se puede cambiar el historial clínico de una prestación iniciada o realizada.",
  has_payments:"Este presupuesto tiene abonos. Conserva las filas originales para proteger sus asignaciones.",
  missing_plan_title:"Falta el título del plan.",
  invalid_index:"Usa el índice exacto de la prestación.",
  needs_item:"El plan necesita al menos una prestación.",
  remove_history:"No quites una prestación con historial clínico por voz.",
  invalid_edit:"Operación no válida.",
  missing_row:"Faltan los datos de la prestación.",
  single_tooth:"Indica una sola pieza con su sistema, Chile o FDI.",
  unit_price:"¿Cuál es el precio unitario en pesos?",
  tariff:"Selecciona una prestación exacta del arancel vigente.",
  missing_label:"Falta el nombre de la prestación.",
  select_treatment:"Indica la prestación o elige una del arancel.",
  phase:"Etapa inválida.",
  billing_unit:"Unidad de cobro inválida.",
  teeth:"Piezas FDI inválidas.",
  zone:"Zona inválida.",
  surfaces:"Indica las caras: mesial, oclusal, distal, vestibular o palatina.",
  area:"Detalle inválido.",
  discount_choice:"Elige un solo tipo de descuento.",
  discount:"Descuento inválido.",
  quantity:"Cantidad o precio inválidos.",
  identity_history:"No cambies la identidad, zona o historial de una prestación realizada o iniciada. Conserva la prestación original; puedes corregir su precio o etapa.",
  no_patient_draft:"Esta ficha no tiene borradores de presupuesto sin guardar. Para uno nuevo usa open_budget_draft.",
  no_open_draft:"No tienes borradores de presupuesto sin guardar.",
  cancelled_request:"La solicitud anterior fue cancelada. Pide guardar otra vez.",
  duplicate_item:"Identificador de prestación inválido o duplicado.",
  total_limit:"El total del plan supera $1.000.000.000.",
  draft_read_failed:"No se pudo consultar el borrador. El resultado del motor no fue válido.",
  context_changed:"Cambió la lista de borradores. No se modificó nada; indica cuál quieres usar.",
  budget_gone:"El presupuesto de origen ya no existe en la ficha.",
  source_changed:"El presupuesto cambió después de preparar el borrador.",
  archived:"El presupuesto ya fue creado y luego archivado o eliminado.",
  replay_changed:"La solicitud ya creó un presupuesto con contenido diferente.",
  missing_revision:"Falta la revisión.",
  locked_saved:"El borrador ya está guardado.",
  locked_discarded:"El borrador ya está descartado.",
  locked_saving:"Hay un guardado de este borrador por verificar.",
  locked_uncertain:"Hay un guardado de este borrador sin confirmar.",
  several_drafts:"Hay varios borradores sin guardar.",
  create_failed:"No se pudo crear el borrador.",
  read_failed:"No se pudo releer el borrador.",
  access_failed:"No se pudo acceder a los borradores.",
  check_items:"Revisa las prestaciones.",
  check_title:"Revisa el título y las prestaciones.",
  check_plan:"Revisa el plan.",
  save_failed:"No se pudo guardar el presupuesto.",
  visit_1:"La atención venció. Consulta el estado, relee los comprobantes y cierra el seguimiento antes de iniciar otra orden.",
  visit_2:"Comprueba la ficha original.",
  visit_3:"Agenda solo para la ficha activa con su identificador.",
  visit_4:"Este paso ya se cerró. No lo repitas.",
  visit_5:"Resuelve primero el paso pendiente de la atención.",
  visit_6:"Relee el registro antes de repetir una escritura. Revisa o cierra el seguimiento.",
  sequence_7:"La orden está en pausa. Vuelve a la ficha original y consulta el estado antes de continuar.",
  sequence_8:"Cambió la ficha o venció la orden. Identifica al paciente y revisa los registros antes de continuar.",
  sequence_9:"La orden corresponde a otra ficha. No se ejecutó el paso.",
  sequence_10:"Paso ya cerrado en esta orden. No lo repitas. Para otra solicitud inicia un seguimiento nuevo o termina el actual.",
  sequence_11:"Primero resuelve el paso pendiente. No se ejecutó esta acción.",
  sequence_12:"Relee el registro antes de continuar. No repitas la escritura. Puedes omitir este paso por voz o terminar el seguimiento.",
  engine_unavailable:"No se pudieron cargar esas funciones. Reintenta select_engine una vez; si vuelve a fallar, dile al profesional que no se hizo y que cierre y vuelva a abrir Niza.",
  unregistered:"La sesión no registró esa herramienta. Comprueba el catálogo y usa una alternativa autorizada. No se ejecutó.",
  save_context_blocked:"El contexto de la orden impidió guardar.",
  screen_paused:"El profesional pausó el control de pantalla. Espera una nueva orden.",
  record_changed:"Cambió la ficha o el formulario. Revisa el contexto antes de continuar.",
  display_required:"Usa la vía directa. Si necesitas abrir una vista, explica cuál y pide que la abran.",
  patient_exact:"Identifica al paciente exacto. No se cambió nada.",
  stop_requested:"No lo hice: el profesional pidió detenerse. No la repitas hasta que dé una orden nueva. Lo preparado (borradores, formularios con datos, la ficha abierta) quedó tal cual: no lo guardes, cierres ni descartes.",
  communication:"La solicitud de comunicación no autoriza abrir ventanas ni modificar citas. Conserva la cita y pregunta solo el dato faltante. Usa prepare_appointment_whatsapp para WhatsApp o send_appointment_email para correo. No cambies de canal.",
  unclassified:"Rechazo sin motivo técnico reconocido.",
} as const;

const rows={
  missing_name:"falta el nombre de la prestación.",
  line_amount:"revisa cantidad y precio unitario; el importe debe coincidir.",
  invalid_unit:"unidad de cobro inválida.",
  missing_amount:"falta el valor en pesos.",
  decimals:"el valor debe ser en pesos enteros, sin decimales.",
  amount_limit:"el valor supera $1.000.000.000.",
  percent:"el descuento debe ser un porcentaje entre 0 y 100.",
  fixed_discount:"el descuento fijo no puede superar el importe ni combinarse con un porcentaje.",
} as const;
type FixedKind=keyof typeof fixed;
type ItemKind=keyof typeof rows|"invalid_item"|"too_many"|"http";
export type BudgetDiagnostic={kind:FixedKind}|{kind:ItemKind;item:number};
const exact=new Map<string,FixedKind>((Object.keys(fixed) as FixedKind[]).map(k=>[fixed[k],k]));
const aliases:Record<string,FixedKind>={draft_not_found:"missing_draft",discarded:"draft_discarded"};

export function budgetDiagnostic(value:Record<string,unknown>):BudgetDiagnostic {
  if(value.reason==="stale_revision" && value.revisionIssue==="missing")return {kind:"compose_missing_revision"};
  if(value.reason==="stale_revision" && value.revisionIssue==="different")return {kind:"compose_different_revision"};
  // El editor y la persistencia envuelven el mismo error. Nunca enviar el texto libre.
  const raw=typeof value.message==="string"?value.message:typeof value.error==="string"?value.error:"";
  const text=raw.trim().replace(/^No pude conservar (?:en el servidor el presupuesto abierto en pantalla|los cambios hechos en el editor): /u,"")
    .replace(/ El borrador se conserva sin cambios\.$/u,"");
  const kind=exact.get(text);
  if(kind)return {kind};
  const line=/^Prestación ([1-9]\d{0,2})(?: «[\s\S]{0,60}»)?: (.+)$/u.exec(text);
  if(line){
    const key=(Object.keys(rows) as (keyof typeof rows)[]).find(k=>rows[k]===line[2]);
    if(key)return {kind:key,item:Number(line[1])};
  }
  const invalid=/^La prestación ([1-9]\d{0,2}) no es válida\.$/u.exec(text);
  if(invalid)return {kind:"invalid_item",item:Number(invalid[1])};
  const limit=/^Un plan admite hasta 100 prestaciones; este tiene (\d{3,6})\.$/u.exec(text);
  if(limit&&Number(limit[1])>100)return {kind:"too_many",item:Number(limit[1])};
  if(/^El presupuesto número \d+ ya fue creado y luego archivado/u.test(text))return {kind:"archived"};
  if(/^La solicitud ya creó el presupuesto número \d+\./u.test(text))return {kind:"replay_changed"};
  const reason=value.reason;
  if(typeof reason==="string"){
    if(Object.hasOwn(aliases,reason))return {kind:aliases[reason]};
    if(Object.hasOwn(fixed,reason))return {kind:reason as FixedKind};
  }
  const status=value.httpStatus??value.status;
  if(typeof status==="number"&&Number.isInteger(status)&&status>=400&&status<=599)return {kind:"http",item:status};
  return {kind:"unclassified"};
}

export function validBudgetDiagnostic(value:unknown):value is BudgetDiagnostic {
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const data=value as Record<string,unknown>;
  if(typeof data.kind!=="string"||!Object.hasOwn(data,"kind"))return false;
  if(Object.hasOwn(fixed,data.kind))return Object.keys(data).length===1;
  if(Object.keys(data).length!==2||!Object.hasOwn(data,"item")||typeof data.item!=="number"||!Number.isSafeInteger(data.item))return false;
  if(data.kind==="http")return data.item>=400&&data.item<=599;
  if(data.kind==="too_many")return data.item>100&&data.item<=999999;
  return (data.kind==="invalid_item"||Object.hasOwn(rows,data.kind))&&data.item>=1&&data.item<=999;
}

export function budgetDiagnosticText(value:BudgetDiagnostic):string {
  if(!("item" in value))return fixed[value.kind];
  if(value.kind==="http")return "SpeakDent rechazó la solicitud (HTTP "+value.item+").";
  if(value.kind==="too_many")return "Un plan admite hasta 100 prestaciones; este tiene "+value.item+".";
  if(value.kind==="invalid_item")return "La prestación "+value.item+" no es válida.";
  return "Prestación "+value.item+": "+rows[value.kind];
}
