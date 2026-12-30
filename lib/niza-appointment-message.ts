import { agendaRefOf, parseAgendaRef } from "./agenda-ref.ts";
import { whatsappNumber } from "./agenda-box.ts";
import { waLink } from "./appointment-cycle.ts";
import { longDayLabel } from "./confirmacion-whatsapp.ts";
import { isFutureChileAppointment } from "./appointment-booking.ts";
import { normalizeHangUp } from "./live-hangup.ts";
import { messageContradicted } from "./niza-doubt.ts";

export const APPOINTMENT_WHATSAPP = "prepare_appointment_whatsapp";
export const appointmentWhatsAppFunction = {
  type: "function" as const, name: APPOINTMENT_WHATSAPP, strict: false,
  description: "Prepara directamente un recordatorio de la cita seleccionada para WhatsApp. Solo tras la orden expresa de enviar por WhatsApp (wasap), usa agendaRef, patientId, day y time exactos de list_agenda; conserva la selección al responder una aclaración. Verifica cita y teléfono en el servidor, sin abrir agenda, ficha ni prioridad. Presenta un botón Abrir WhatsApp en Niza; el usuario pulsa Enviar en WhatsApp. No envía automáticamente, no cambia estado, no confirma asistencia. No uses press_button ni otro canal como respaldo. Si no se puede verificar el destinatario, informa el motivo.",
  parameters: { type: "object", properties: {
    agendaRef: { type: "string", description: "Referencia exacta de list_agenda" },
    patientId: { type: "integer", minimum: 1, description: "Paciente vinculado en list_agenda" },
    day: { type: "string", description: "Fecha exacta YYYY-MM-DD" },
    time: { type: "string", description: "Hora exacta HH:MM de Chile" },
  }, required: ["agendaRef", "patientId", "day", "time"], additionalProperties: false },
};

type Row = { source: string; id: number; googleCalendarKey?: string | null; googleEventKey?: string | null; patientId: number | null; patientName: string; phone: string; day: string; start: string; status: string; google: boolean; declined?: boolean };
const failure = (message: string) => ({ prepared: false as const, sent: false as const, message });
export function validAppointmentMessageArgs(args: Record<string, unknown>, now = new Date()) {
  return !!parseAgendaRef(args.agendaRef) && typeof args.patientId === "number" && Number.isSafeInteger(args.patientId) && args.patientId > 0
    && typeof args.day === "string" && typeof args.time === "string" && isFutureChileAppointment(args.day, args.time, now);
}
/** Pure: no network, no state changes, no guessed phone number, no external messaging provider. */
export function prepareAppointmentWhatsApp(rows: readonly Row[], args: Record<string, unknown>, googleChecked: boolean, now = new Date()) {
  if (!validAppointmentMessageArgs(args, now)) return failure("Identifica una cita futura y su ficha vinculada, con fecha, hora y referencia exactas.");
  const matches = rows.filter(row => agendaRefOf(row) === args.agendaRef && row.patientId === args.patientId && row.day === args.day && row.start === args.time);
  if (matches.length !== 1) return failure("La cita cambió o no corresponde al paciente elegido. Vuelve a consultar esa fecha.");
  const row = matches[0]!;
  if ((row.source === "cal" || row.google) && !googleChecked) return failure("No pude verificar Google Calendar en vivo. Revisa la cita antes de preparar el mensaje.");
  if (row.declined || !["agendada", "confirmada", "notificada_email", "notificada_whatsapp", "confirmada_email", "confirmada_whatsapp"].includes(row.status)) return failure("La cita no está vigente para recordatorios o el paciente avisó que no asistirá. No se preparó ningún mensaje.");
  const phone = whatsappNumber(row.phone);
  if (!phone || !row.patientName.trim()) return failure("La ficha vinculada no tiene un celular válido. No elegiré otro destinatario.");
  const first = row.patientName.trim().split(/\s+/)[0];
  const message = "Hola " + first + ", le recordamos su cita el " + longDayLabel(row.day) + " a las " + row.start + ".";
  return { prepared: true as const, sent: false as const, requiresManualSend: true as const, patientName: row.patientName, day: row.day, time: row.start, whatsappUrl: waLink(phone, message), message: "Mensaje listo. Usa el botón Abrir WhatsApp y pulsa Enviar allí. Aún no se envió ni se cambió el estado de la cita." };
}
export function isPreparedWhatsAppUrl(value: unknown): value is string {
  return typeof value === "string" && /^https:\/\/wa\.me\/\d{8,15}\?text=/.test(value) && value.length < 2000;
}

export type AppointmentCommunication = "pending" | "whatsapp" | "email" | null;
/** Las aclaraciones pertenecen al envío. Un objetivo independiente lo termina.
 * La decisión depende de las palabras del profesional, nunca del nombre de la
 * herramienta que propuso el modelo. Un parcial solo puede retirar contexto. */
export function separateAppointmentTask(text:string,final=true){
  const order=normalizeHangUp(text).replace(/^(?:(?:niza|nisa|ahora|ya|ok|oye|por favor|entonces|bien|perfecto|gracias|quiero que|quiero|necesito que|necesito|vamos a|puedes|podrias|y) )+/,"");
  // Mantener referencias de la cita, la selección de canal y correcciones del destinatario.
  if (/^(?:no|sin|por|para|del|a las|el de|la de|mejor por|cierra|cierrala|cierralo)\b/.test(order))return false;
  if (/^(?:envi|mand|reenvi|remit|notific)\w*\b/.test(order))
    return /\b(?:presupuestos?|receta|certificado|documento|boleta|informe|radiografia|evolucion|consentimiento|ficha)\b/.test(order)
      && !/\b(?:cita|hora|recordatorio)\b/.test(order);
  if (/\b(?:envi|mand|reenvi|notific)\w*\b/.test(order)&&/\b(?:cita|hora|recordatorio)\b/.test(order))return false;
  if (/^(?:busca|buscame|muestra|muestrame|consulta|revisa|abre|abrir|dime|lee|ver)\b/.test(order)
      && /\b(?:cita|hora|agenda|correo|telefono|destinatario|numero|contacto|whatsapp)\b/.test(order)
      && !/\b(?:ficha|evolucion|odontograma|anamnesis)\b/.test(order))return false;
  // «Muestra la…» puede acabar en «agenda». Sin cierre se necesita un
  // objetivo inequívoco, no basta el verbo ni un nombre a medio dictar.
  if(!final)return /\b(?:ficha|evolucion|evoluciona|evolucionar|evoluciones|odontograma|periodontograma|anamnesis|presupuesto|arancel(?:es)?|pago|pagos|receta|certificado|consentimiento|radiografia|inventario|nuevo paciente|paciente nuevo|nueva cita)\b/.test(order);
  const command=order.split(" ",1)[0];
  return /^(?:evolucion|dicta|anota|marca|registra|ingresa|guarda|receta|diagnostica|cotiza|presupuest|cobra|abono|bloquea|desbloquea|imprim|reagenda|agenda|programa|elimina|descarta|abre|abrir|muestra|consulta|revisa|prepara|redacta|genera|crea|completa|modifica|agrega|actualiza|edita)/.test(command)
    || command==="lee"
    || /\b(?:ficha|evolucion\w*|odontograma|periodontograma|anamnesis|presupuesto|arancel\w*|pagos?|receta|certificado|consentimiento|radiografia|caja|inventario)\b/.test(order);
}

export function appointmentCommunicationTurn(previous: AppointmentCommunication, text: string): AppointmentCommunication {
  const clean = normalizeHangUp(text);
  if (previous && separateAppointmentTask(clean)) previous=null;
  // Una agenda para el equipo no es un recordatorio dirigido al paciente.
  if (/\bagenda\b/.test(clean) && /\b(semanal|semana|equipo|asistente|tecnic[oa]|tens|tons|recepcion|turno)\b/.test(clean)
      && /\b(?:reenvi|envi|mand)[a-z]*\b/.test(clean)) return null;
  // Evolucionar es otra tarea: el envío anterior no puede seguir decidiendo cómo se busca la ficha (26-dic-2026).
  if (/\b(?:evoluciona|evolucionar|evolucionemos|evolucionale|evolucion|odontograma)\b/.test(clean)
      && !/\b(?:envi[a-z]*|mand[a-z]*|reenvi[a-z]*|remit[a-z]*)\b/.test(clean)) return null;
  // A new explicit request to modify a record is distinct from selecting a reminder.
  if (/^(?:(?:niza|nisa|ya|ahora|oye|por favor) )*(?:marca|marcale|marcar|confirma|confirmale|cancela|cancelale|mueve|muevele|reagenda|agenda|agendale|anula|elimina|registra|guarda|dicta|receta|bloquea|desbloquea)\b/.test(clean)
      && !/\b(?:envia|enviar|enviale|manda|mandale|mandar|correo|whatsapp|wasap|guasap)\b/.test(clean)) return null;
  if (/\b(?:olvida|olvidalo|no envies|no la envies|no lo envies|no mandes|no la mandes|no lo mandes|desiste)\b/.test(clean)) return null;
  if (previous==="whatsapp" && /^(?:no|sin) (?:por )?(?:correo|email|mail)$/.test(clean)) return previous;
  if (/^(?:niza )?(?:no|espera|detente|cancelalo|dejalo|mejor no)(?: por favor)?$/.test(clean) ||
      /\b(?:(?:no|sin|nunca|evita) (?:quiero que |quiero |vayas a |le |se lo |se la |la |lo )*(?:envi\w*|mand\w*|reenvi\w*|notific\w*|(?:por )?(?:correo|email|mail))|cancelar el envio|todavia no|mejor no|no lo hagas|no lo hagas todavia)\b/.test(clean)) return null;
  const send = /\b(?:envi[a-z]*|mand[a-z]*|reenvi[a-z]*|remit[a-z]*|recuerd[a-z]*|notific[a-z]*)\b/.test(clean);
  const appointment = /\b(?:hora|cita|recordatorio|agenda|confirmacion de (?:su |la )?atencion)\b/.test(clean);
  const emailPronoun = /\b(?:enviala|envialo|mandala|mandalo|reenviala|remitela)\b/.test(clean) && /\b(?:correo|email|mail)\b/.test(clean);
  const confirmationMail = /\b(?:correo|email|mail) de (?:confirmacion|recordatorio)\b/.test(clean) && /\b(?:envia|enviale|manda|mandale|reenviar|reenvia|reenviale|enviar|mandar)\b/.test(clean);
  if (!previous && !(send && appointment) && !emailPronoun && !confirmationMail) return null;
  if (!/\b(?:no|sin) (?:por )?(?:whatsapp|wasap|watsap|guasap|guatsap|wsp|correo|email|mail)\b/.test(clean)) {
    if ((send || /^(?:por |via )?(?:whatsapp|wasap|watsap|guasap|guatsap|wsp)$/.test(clean)) && /\b(?:whatsapp|wasap|watsap|guasap|guatsap|wsp)\b/.test(clean)) return "whatsapp";
    if ((send || /^(?:por |via )?(?:correo|email|mail)(?: electronico)?$/.test(clean)) && /\b(?:correo|email|mail)\b/.test(clean)) return "email";
  }
  return previous ?? "pending";
}
/** Única transición de canal para chat, voz y audio parcial en la cola.
 * Se invalidan las ofertas transitorias, jamás los recibos de envío. */
export function routeAppointmentContext(previous:AppointmentCommunication,text:string,final:boolean,
  mail:{pending?:unknown;reviews:Map<string,unknown>}){
  const separate=separateAppointmentTask(text,final);
  const next=final?appointmentCommunicationTurn(previous,text):separate?null:previous;
  const detached=(previous!==null && previous!==next) ||
    (separate && (!!mail.pending || mail.reviews.size>0));
  if(detached){
    mail.pending=undefined;
    mail.reviews.clear();
  }
  return {next,detached};
}

/** Un recibo de envío cierra su canal. Una vista previa o una respuesta incierta no es un recibo. */
export function communicationFinished(tool:string,output:string){
  if(tool!=="send_budget_email" && tool!=="send_appointment_email")return false;
  try{
    const receipt=JSON.parse(output);
    return receipt?.sent===true && !receipt.uncertain && !receipt.blocked && !receipt.error;
  }catch{return false;}
}
const screenControls = new Set(["press_button", "complete_task", "click", "press_key", "type_text", "choose_option", "fill_field", "select_option", "fill_form", "scroll_screen", "zoom_screen", "list_buttons", "get_screen_state", "look_at_screen"]);
const stateChanges = new Set(["set_appointment_status", "create_appointment", "move_app_appointment", "move_agenda_event", "cancel_app_appointment", "cancel_agenda_event"]);
export function appointmentCommunicationBlocked(name: string, mode: AppointmentCommunication, explicitDisplay: boolean, text: string, isNavigation: boolean, hasConfirmationId = false): boolean {
  // Sin canal reconocido, WhatsApp solo prepara un enlace que la persona envía: basta que nada lo contradiga. El correo pregunta antes.
  if (!mode) return name === APPOINTMENT_WHATSAPP ? messageContradicted(text,"whatsapp") : name === "send_appointment_email";
  if (name === "send_appointment_email") return mode !== "email";
  if (name === APPOINTMENT_WHATSAPP) return mode !== "whatsapp";
  if (stateChanges.has(name)) return true;
  if (name === "close_window") return !(/\b(?:cierra|cierrala|cierralo|cerrar)\b/.test(normalizeHangUp(text)) || (hasConfirmationId && /\b(?:confirmo|autorizado|autorizo|si|dale|hazlo)\b/.test(normalizeHangUp(text))));
  // Existing email preview workflow remains available only if the user explicitly selected email.
  if (mode === "email") return false;
  if (screenControls.has(name) && !["list_buttons", "get_screen_state", "look_at_screen", "scroll_screen", "zoom_screen"].includes(name)) return true;
  return !explicitDisplay && (isNavigation || screenControls.has(name) || name === "show_app");
}

// En iOS puede haber solo deltas. Nunca basta el silencio, una sugerencia o el canal del turno anterior.
export function settledAppointmentMail(phrase:string|null, current:string, lastInput:number, now:number){
  if(!phrase || !lastInput || now-lastInput<1800 || now-lastInput>15000 || normalizeHangUp(current)!==normalizeHangUp(phrase))return false;
  const order=normalizeHangUp(phrase);
  return /^(?:(?:niza|nisa|oye|ahora|por favor|porfa|ya|entonces) )*(?:envia|enviale|manda|mandale|reenvia|reenviale)\b/.test(order)
    && /\b(?:cita|hora|recordatorio|confirmacion)\b/.test(order)
    && !/\b(?:no|nunca|pero|espera|detente|despues|todavia|mejor|cancelar|whatsapp|wasap|si|cuando|antes|quizas|pendiente|presupuesto|receta)\b/.test(order)
    && appointmentCommunicationTurn(null,phrase)==="email";
}
