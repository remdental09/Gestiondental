import { operationPhase } from "./live-orchestrator.ts";
import { screenActivity } from "./live-screen-activity.ts";
export type MobileProgress = { label: string; phase: "thinking" | "working" | "waiting" | "finished" | "error"; status: string };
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
  if (current.label === "Guardar presupuesto" && value.saved === false && typeof value.message === "string") {
    const message=value.message;
    const status=value.uncertain===true ? "Guardado sin verificar. Revisa la ficha antes de repetir." :
      /sin precio|valores por definir/i.test(message) ? "Faltan precios. Revisa el borrador." :
      /cambi[oó]|revisi[oó]n|versi[oó]n/i.test(message) ? "El borrador cambió. Revisa su versión." :
      /permite|autorizad|permiso/i.test(message) ? "Revisa los permisos del paciente y la clínica." :
      /borrador|editor/i.test(message) ? "No se encontró el borrador activo." :
      "Guardado pendiente. Revisa el mensaje de Niza.";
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
    case "verified_success": return { ...current, phase: "finished", status: value.created === true && value.calendar === "pending" ? "Cita verificada · Google pendiente" : value.created === true && value.calendar === "queue-error" ? "Cita verificada · revisar Google" : "Resultado verificado" };
    default: return { ...current, phase: "finished", status: "Resultado recibido; Niza te informa" };
  }
}
export function mobileResponseFinished(current: MobileProgress | null, failed: boolean): MobileProgress | null {
  if (failed) return { ...(current ?? mobileThinking()), phase: "error", status: "La respuesta se interrumpió" };
  if (current?.phase === "thinking") return { ...current, phase: "finished", status: "Respuesta preparada" };
  return current;
}
