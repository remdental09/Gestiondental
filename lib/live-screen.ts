import type { ScreenDetails } from "./live-ui.ts";
import type { FormNews } from "./niza-form-map.ts";

/**
 * Estado de la pantalla para Niza: en qué sección quedó, qué pestaña y ficha están abiertas, si hay un diálogo y qué
 * campos obligatorios faltan. Cada herramienta de pantalla lo devuelve en `state` y `get_screen_state` lo entrega a
 * pedido, para que Niza confirme dónde quedó y se corrija sola en vez de suponer.
 */
export type LiveScreen = {
  section: string;
  tab?: string;
  patient?: string;
  patientId?: number;
  patientSafety?: { birthDate?: string; allergies?: string; history?: string };
};
export type LiveScreenState = LiveScreen & ScreenDetails & { form?: FormNews };

export const liveScreenNames = new Set(["get_screen_state"]);

export const liveScreenFunctions = [{
  type: "function" as const, name: "get_screen_state", strict: false,
  description: "Consulta primero domView para ubicar los controles de la vista activa. Es parcial y no prueba que una acción tuvo éxito. Dice qué hay en la pantalla de SpeakDent ahora: sección, pestaña y ficha abiertas, diálogo abierto, campos obligatorios vacíos o con error (pendingFields) y avisos (alerts); con un formulario abierto, form trae todas sus cajas, casillas y botones. Úsala antes de actuar si no sabes dónde está el profesional, y después de llenar un formulario para ver qué falta. No cambia nada.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}];

/** Junta la pantalla que informa la app con lo que se ve en ella (diálogo, campos pendientes y avisos). */
export function liveScreenState(screen: LiveScreen | undefined, details: ScreenDetails, form?: FormNews): LiveScreenState {
  const base: LiveScreen = screen?.section ? { section: screen.section } : { section: "desconocida" };
  if (screen?.tab) base.tab = screen.tab;
  if (screen?.patient) base.patient = screen.patient;
  if (screen?.patientId && Number.isSafeInteger(screen.patientId) && screen.patientId > 0) base.patientId = screen.patientId;
  return { ...base, ...(details.domView ? {domView:details.domView} : {}), ...(details.dialog ? { dialog: details.dialog } : {}), ...(details.panel ? { panel: details.panel } : {}), ...(details.tooth ? { tooth: details.tooth } : {}), pendingFields: details.pendingFields, alerts: details.alerts, ...(form ? { form } : {}) };
}

/** Texto breve del estado (para el panel y para el registro de fallos, sin el nombre del paciente). */
export function describeScreen(screen: LiveScreen | undefined, withPatient = false): string {
  if (!screen?.section) return "pantalla desconocida";
  return [screen.section, screen.tab, withPatient ? screen.patient : ""].filter(Boolean).join(" › ");
}

/** Consultas que son de UNA ficha: si Niza no pasa patientId y hay una ficha abierta, se usa esa (no la adivina: es la que se ve). */
export const PATIENT_SCOPED_READS = new Set(["list_patient_images", "list_patient_evolutions", "get_patient_record", "get_dental_chart", "list_patient_payments", "list_budget_treatments"]);

/**
 * Completa patientId con la ficha abierta cuando falta (fallo real del 10-dic-2026: list_patient_images sin patientId en
 * Imagenología respondía «Ficha inválida.»). Si Niza pasó un patientId, se respeta tal cual.
 */
export function withScreenPatient(name: string, args: Record<string, unknown>, screen: LiveScreen | undefined): { args: Record<string, unknown>; fromScreen: boolean } {
  const missing = args.patientId === undefined || args.patientId === null || args.patientId === "";
  const id = screen?.patientId;
  if (!PATIENT_SCOPED_READS.has(name) || !missing || !id || !Number.isSafeInteger(id) || id <= 0) return { args, fromScreen: false };
  return { args: { ...args, patientId: id }, fromScreen: true };
}

/** Una selección por conversación puede diferir de la ficha bajo el micrófono.
 * Vive solo en la sesión. Nunca proporciona un destinatario implícito para escribir. */
export class MobileRecordScope {
  private selection?: { id: number; scope: number } | null;

  reset() { this.selection = null; }
  accept(id: number, scope: number) {
    this.selection = Number.isSafeInteger(id) && id > 0 ? {id,scope} : null;
  }
  resolve(name: string, args: Record<string,unknown>, scope: number, visibleId?: number) {
    const selected = this.selection;
    if (selected === undefined) return {args};
    const read = PATIENT_SCOPED_READS.has(name) || ["read_patient_anamnesis","consult_patient_sequence","review_clinical_alerts","consult_specialty_record","review_patient_image"].includes(name);
    if (!read && name !== "mark_teeth" && name !== "structure_clinical_evolution") return {args};
    const missing = args.patientId === undefined || args.patientId === null || args.patientId === "";
    const active = selected && selected.scope === scope ? selected.id : undefined;
    const problem = {blocked:true, message:"Verifica el paciente solicitado con find_patient y su identificador exacto. No uses la ficha anterior ni supongas el destinatario."};
    if (!missing) {
      if (active && active !== visibleId && active !== args.patientId) return {args,problem};
      return {args, directId: read && active === args.patientId ? active : undefined};
    }
    if (!active) return {args,problem};
    if (!read) return active === visibleId ? {args} : {args,problem};
    return {args:{...args,patientId:active},directId:active};
  }
}
