/** Verificador común de Niza (mejora 2, 12-dic-2026).
 * Después de una escritura por voz, se relee el dato con una lectura independiente de SpeakDent y se marca
 * verified=true solo si coincide con lo pedido; si no coincide, verificationFailed=true y no se repite nada.
 * Las escrituras que ya releen por dentro (pieza, cara, contacto, periodontograma, evolución) traen su propio
 * verified=true y se respetan. Sin datos de pacientes guardados: solo se compara y se agrega el estado.
 */

import {normalizePatientName} from "../app/patient-identity.ts";
import {sameRut} from "./live-rut-field.ts";

type Raw = Record<string, unknown>;
export type LiveRead = (name: string, args: Raw) => Promise<unknown>;

const parse = (text: string): Raw | null => {
  try { const v = JSON.parse(text); return v && typeof v === "object" && !Array.isArray(v) ? v as Raw : null; } catch { return null; }
};
const record = (value: unknown): Raw | null => value && typeof value === "object" && !Array.isArray(value) ? value as Raw : null;
const inactive = (status: unknown) => status === "cancelada" || status === "reagendada";

/** Escrituras que este verificador relee. Las demás conservan lo que diga su función. */
export const verifiedWriteNames = new Set(["create_appointment", "move_app_appointment", "cancel_app_appointment", "cancel_agenda_event", "move_agenda_event", "fill_new_patient_form"]);

/** ¿La cita releída coincide con lo guardado? */
function appointmentMatches(list: unknown, id: number, day: string, time: string, minutes?: number, patientId?: number, boxId?: number): boolean {
  const rows = record(list)?.appointments;
  if (!Array.isArray(rows)) return false;
  return rows.some(row => {
    const r = record(row);
    return !!r && r.appointmentId === id && (patientId === undefined || r.patientId === patientId) && r.day === day && r.time === time && (minutes === undefined || r.minutes === minutes) && (boxId === undefined || r.boxId === boxId) && !inactive(r.status);
  });
}

/** Relee la agenda del día incluyendo canceladas y sigue las páginas hasta hallar la cita por su agendaRef. */
async function readAgendaDay(read: LiveRead, day: string, ref: string): Promise<{ found: Raw | null; truncated: boolean } | null> {
  let offset = 0;
  for (let page = 0; page < 10; page++) {
    const list = record(await readWhole(read, "list_agenda", { from: day, to: day, includeCancelled: true, ...(offset ? { offset } : {}) }));
    if (!list || typeof list.error === "string" || !Array.isArray(list.appointments)) return null;
    const found = list.appointments.map(record).find(row => row?.agendaRef === ref);
    if (found) return { found, truncated: false };
    if (list.truncated !== true || typeof list.nextOffset !== "number") return { found: null, truncated: false };
    offset = list.nextOffset;
  }
  return { found: null, truncated: true };
}

type Check = { verified: boolean } | null; // null = no se pudo releer

/** Una lectura larga llega en fragmentos de transporte (lib/live-read-pagination.ts): se arma completa antes de comparar.
 * Una lectura incompleta o que cambió no es un desacuerdo confirmado: devuelve null (no se pudo releer). */
export async function readWhole(read: LiveRead, name: string, args: Raw, maxFragments = 8): Promise<unknown> {
  const first = await read(name, args);
  const head = record(first);
  if (!head || typeof head.fragment !== "string") return head?.readChanged === true ? null : first;
  let text = "";
  let current: Raw | null = head;
  for (let i = 0; i < maxFragments && current; i++) {
    if (typeof current.fragment !== "string") return null; // la lectura cambió a mitad de camino
    text += current.fragment;
    if (current.nextResponseOffset === null || current.nextResponseOffset === undefined) {
      try { return JSON.parse(text); } catch { return null; }
    }
    if (typeof current.nextResponseOffset !== "number" || typeof current.responseVersion !== "string") return null;
    current = record(await read(name, { ...args, responseOffset: current.nextResponseOffset, responseVersion: current.responseVersion }));
  }
  return null;
}

async function check(name: string, args: Raw, value: Raw, read: LiveRead): Promise<Check> {
  if (name === "create_appointment" || name === "move_app_appointment") {
    const appointment = record(value.appointment);
    const id = Number(appointment?.id), day = String(appointment?.day ?? ""), time = String(appointment?.time ?? "");
    const returnedPatient = appointment?.patient_id ?? appointment?.patientId;
    const patientId = Number(args.patientId ?? returnedPatient);
    if (args.patientId != null || returnedPatient != null) {
      if (!Number.isSafeInteger(patientId) || patientId < 1 || (returnedPatient != null && Number(returnedPatient) !== patientId)) return { verified: false };
    }
    if (name === "move_app_appointment" && args.appointmentId !== undefined && Number(args.appointmentId) !== id) return { verified: false };
    if (args.minutes !== undefined && (Number(args.minutes) !== appointment?.minutes || !Number.isSafeInteger(appointment?.minutes))) return { verified: false };
    if (!Number.isSafeInteger(id) || !day || !time) return { verified: false };
    // Lo guardado debe ser lo pedido (fecha y hora dichas), no solo lo que el servidor devolvió.
    if ((args.day !== undefined && args.day !== day) || (args.time !== undefined && args.time !== time)) return { verified: false };
    const minutes = typeof appointment?.minutes === "number" ? appointment.minutes : undefined;
    const list = await readWhole(read, "list_app_appointments", { day, ...(Number.isSafeInteger(patientId) && patientId > 0 ? { patientId } : {}) });
    if (!record(list) || typeof record(list)?.error === "string") return null;
    const boxId = name === "create_appointment" && typeof value.selectedBoxId === "number" ? value.selectedBoxId : undefined;
    return { verified: appointmentMatches(list, id, day, time, minutes, Number.isSafeInteger(patientId) ? patientId : undefined, boxId) };
  }
  if (name === "fill_new_patient_form") {
    const record_ = await readWhole(read, "get_patient_record", { patientId: value.patientId });
    const found = record(record_);
    if (!found || typeof found.error === "string" && found.found !== false) return null;
    if (found.found === false) return { verified: false };
    const patient=record(found.patient);
    return { verified: patient?.id === value.patientId && patient?.name === value.name &&
      (args.fromAttachment!==true || (typeof args.name==="string" && typeof patient?.name==="string" &&
        normalizePatientName(patient.name)===normalizePatientName(args.name) && typeof args.rut==="string" && sameRut(args.rut,patient.rut))) };
  }
  if (name === "move_agenda_event") {
    const ref = value.agendaRef, day = String(value.day ?? ""), time = String(value.time ?? "");
    if (typeof ref !== "string" || !day || !time) return { verified: false };
    if ((args.newDay !== undefined && args.newDay !== day) || (args.newTime !== undefined && args.newTime !== time)) return { verified: false };
    const list = await readAgendaDay(read, day, ref);
    if (list === null) return null;
    const found = list.found;
    if (!found) return list.truncated ? null : { verified: false };
    return { verified: found.day === day && found.time === time && found.status !== "cancelada" };
  }
  if (name === "cancel_agenda_event") {
    // Cita de Google o sin ficha: se relee la agenda de ese día (list_agenda) y se busca por agendaRef.
    const ref = value.agendaRef, day = String(value.day ?? args.day ?? "");
    if (typeof ref !== "string" || !day) return { verified: false };
    const list = await readAgendaDay(read, day, ref);
    if (list === null) return null;
    const found = list.found;
    if (value.action === "eliminar") return found ? { verified: false } : list.truncated === true ? null : { verified: true };
    return found ? { verified: found.status === "cancelada" } : { verified: false };
  }
  if (name === "cancel_app_appointment") {
    // La anulación ya se relee en la base (estado «cancelada» tras escribir); la agenda del día no se conoce aquí.
    return { verified: value.cancelled === true && value.status === "cancelada" && value.appointmentId === args.appointmentId };
  }
  return null;
}

/** ¿La función informó que escribió? (cada una lo dice a su manera) */
function reportedWrite(name: string, value: Raw): boolean {
  if (typeof value.error === "string" || value.needsConfirmation === true || value.needsVoiceConfirmation === true) return false;
  if (name === "create_appointment") return value.created === true;
  if (name === "move_app_appointment") return value.changed === true;
  if (name === "cancel_app_appointment") return value.cancelled === true && value.status === "cancelada";
  if (name === "move_agenda_event") return value.moved === true;
  if (name === "cancel_agenda_event") return value.action === "eliminar" ? value.deleted === true : value.cancelled === true && value.status === "cancelada";
  // Ingreso de paciente: solo el cierre (sin más preguntas) y con ficha y nombre; los pasos intermedios no se releen.
  if (name === "fill_new_patient_form") return value.created === true && value.inProgress !== true && Number.isSafeInteger(value.patientId) && typeof value.name === "string" && !!value.name;
  return false;
}

/** Agrega el resultado de la relectura a la salida de una escritura que se informó como hecha. */
export async function verifyWrite(name: string, args: Raw, output: string, read: LiveRead): Promise<string> {
  if (!verifiedWriteNames.has(name)) return output;
  const value = parse(output);
  const attachment=name==="fill_new_patient_form" && args.fromAttachment===true;
  if (!value || (value.verified === true && !attachment && name !== "create_appointment" && name !== "move_app_appointment")) return output;
  if (name === "create_appointment" && value.verifiedBy === "booking_readback" && value.verified === true) {
    const row = record(value.appointment);
    const patient = args.patientId ?? value.patientId;
    if (row && Number.isSafeInteger(row.id) && Number.isSafeInteger(patient) && row.patient_id === patient && row.day === args.day && row.time === args.time && row.minutes === args.minutes && row.reason === args.reason && typeof value.selectedBoxId === "number" && row.box_id === value.selectedBoxId) return JSON.stringify({...value,saved:true});
    // Si el recibo no coincide, se conserva el verificador independiente habitual.
  }
  if (name === "create_appointment" && value.verificationFailed === true && value.googleCheck === "imported_only") return output;
  const known=attachment && value.alreadyRegistered===true && Number.isSafeInteger(value.patientId);
  if (!known && !reportedWrite(name, value)) return output;
  // saved=true unifica cómo se lee el resultado (operationPhase): las citas informan created/changed/cancelled.
  if (name !== "fill_new_patient_form") value.saved = true;
  let result: Check;
  try { result = await check(name, args, value, read); } catch { result = null; }
  // Una segunda lectura ante fallas de transporte. Nunca repetir la escritura.
  if (!result && (name === "create_appointment" || name === "move_app_appointment")) {
    try { result = await check(name, args, value, read); } catch { result = null; }
  }
  if (attachment && !result?.verified) return JSON.stringify({...value,verified:false,
    ...(result?{verificationFailed:true}:{verificationUnavailable:true}),
    message:"No pude cotejar la ficha, el nombre y el RUT al releer. Revisa la identidad antes de preparar la orden. No repitas el ingreso."});
  if (!result) return JSON.stringify({ ...value, verified: false, verificationUnavailable: true, verificationNote: "No se pudo releer para verificar. Dilo así: guardado, sin verificar." });
  if (result.verified) return JSON.stringify({ ...value, verified: true, verifiedBy: "relectura" });
  return JSON.stringify({ ...value, verified: false, verificationFailed: true, message: "SpeakDent informó el cambio, pero al releer no coincide con lo pedido. No lo repitas: pide revisar la agenda." });
}

export const VERIFY_INSTRUCTION = "Verificación: después de guardar, SpeakDent relee el dato. Con operationPhase verified_success di que quedó guardado y verificado («Listo, verificado»). Con reported_success di «guardado» sin decir verificado. Con verificationFailed di que no pudiste confirmarlo al releer y que lo revise; nunca repitas la escritura por tu cuenta.";
