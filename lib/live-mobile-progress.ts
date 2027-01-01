import { operationPhase } from "./live-orchestrator.ts";
import { screenActivity } from "./live-screen-activity.ts";
export type MobileProgress = { label: string; phase: "thinking" | "working" | "waiting" | "finished" | "error"; status: string; calendarWarning?: boolean };
export const mobileThinking = (): MobileProgress => ({ label: "Preparar respuesta", phase: "thinking", status: "Niza está procesando tu solicitud" });
const extra: Record<string, string> = {
  select_engine: "Preparar herramientas", fill_new_patient_form: "Completar ficha de ingreso",
  fill_clinical_document: "Preparar documento clínico", create_reminder: "Guardar recordatorio",
  list_reminders: "Consultar recordatorios", update_reminder: "Actualizar recordatorio", delete_reminder: "Eliminar recordatorio",
  print_document: "Preparar impresión", print_local_document: "Preparar impresión",
  get_screen_state: "Consultar pantalla", look_at_screen: "Revisar pantalla",
  update_patient_contact: "Actualizar datos de contacto", prepare_appointment_email: "Preparar correo de cita",
  send_appointment_email: "Enviar correo de cita", list_printers: "Consultar impresoras", track_patient_tasks: "Revisar tareas pendientes",
};
/** Etiquetas fijas: no exponer argumentos ni transcripciones. */
export function mobileToolProgress(name: string): MobileProgress {
  const label = (Object.hasOwn(extra, name) ? extra[name] : screenActivity(name, {})?.label) ?? "Procesar solicitud";
  return { label, phase: "working", status: "Niza está trabajando" };
}
export function mobileToolResult(current: MobileProgress, output: string): MobileProgress {
  let value: Record<string, unknown>;
  try { value = JSON.parse(output); if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(); }
  catch { return { ...current, phase: "error", status: "No se pudo comprobar el resultado" }; }
  if (current.label === extra.select_engine && value.loaded === false)
    return { ...current, phase:"error", status:"No se confirmó la carga de herramientas. Revisa lo pendiente antes de repetir." };
  if (current.label === extra.select_engine && value.loaded === true && value.toolsRecovered === true)
    return { ...current, phase:"finished", status:"Herramientas disponibles tras el aviso de GPT-Live." };
  if (current.label === "Guardar presupuesto" && value.saved === false) {
    const reason=String(value.reason??"");
    if (value.needsVoiceConfirmation===true || value.needsConfirmation===true)
      return {...current,phase:"waiting",status:"Esperando tu confirmación"};
    if (value.cancelled===true) return {...current,phase:"finished",status:"Acción cancelada"};
    if (value.needsPriceDecision===true || Number(value.undefinedPrices)>0)
      return {...current,phase:"waiting",status:"Faltan precios. Revisa el borrador."};
    if (value.needsChoice===true || reason==="several_drafts")
      return {...current,phase:"waiting",status:"Hay varios borradores. Elige cuál guardar."};
    if (reason==="save_intent_required")
      return {...current,phase:"waiting",status:"Borrador conservado. Falta la orden de guardar."};
    if (reason==="draft_identity_required")
      return {...current,phase:"waiting",status:"Identifica el paciente y borrador que deseas guardar."};
    if (value.uncertain===true)
      return {...current,phase:"error",status:"Guardado sin verificar. Revisa la ficha antes de repetir."};
    if (value.pending===true)
      return {...current,phase:"working",status:"Guardado en proceso. No repitas la orden."};
    const status=reason==="no_open_draft"||reason==="draft_not_found"?"No se encontró el borrador activo.":
      reason==="stale_revision"||reason==="source_changed"||value.conflict===true?"El borrador cambió. Revisa su versión.":
      reason==="permission"||reason==="authentication"||reason==="request_origin"?"Revisa la sesión y los permisos de la clínica.":
      reason==="patient_mismatch"||reason==="patient_unavailable"||reason==="draft_identity_invalid"?"Confirma la ficha y el borrador correctos.":
      reason==="save_context_changed"?"Cambió la sesión o ficha. El borrador se conserva.":
      reason==="editor_unavailable"?"El ejecutor de presupuestos no está disponible.":
      reason==="draft_response_invalid"?"No se pudo verificar la identidad del borrador.":
      "No se completó el guardado. Revisa el mensaje de Niza.";
    return {...current,phase:"error",status};
  }
  if (value.blocked === true) return { ...current, phase: "waiting", status: "Acción detenida; revisa la respuesta de Niza" };
  if (value.cancelled === true && value.saved !== true) return { ...current, phase: "finished", status: "Acción cancelada" };
  switch (operationPhase(value)) {
    case "awaiting_confirmation": return { ...current, phase: "waiting", status: "Esperando tu confirmación" };
    case "awaiting_input": return { ...current, phase: "waiting", status: "Esperando información" };
    case "proposal": return { ...current, phase: "waiting", status: "Propuesta preparada; pendiente de revisión" };
    case "failed": return { ...current, phase: "error", status: "No se completó la acción" };
    case "partial": return { ...current, phase: "error", status: "Acción parcialmente completada" };
    case "verified_success":
      if (value.created === true && (value.calendar === "pending" || value.calendar === "queue-error"))
        return { ...current, phase: "finished", calendarWarning: true, status: value.calendar === "pending" ? "Cita verificada · Google pendiente" : "Cita verificada · revisar Google" };
      return { ...current, phase: "finished", status: "Resultado verificado" };
    default: return { ...current, phase: "finished", status: "Resultado recibido; Niza te informa" };
  }
}
export function mobileResponseFinished(current: MobileProgress | null, failed: boolean): MobileProgress | null {
  // El fallo de la respuesta hablada no revierte el recibo del ejecutor ni oculta el motivo de guardado.
  if(failed&&current?.label==="Guardar presupuesto"&&["finished","waiting","error"].includes(current.phase))return current;
  if (failed) return { ...(current ?? mobileThinking()), phase: "error", status: "La respuesta se interrumpió" };
  if (current?.phase === "thinking") return { ...current, phase: "finished", status: "Respuesta preparada" };
  return current;
}
