import {universalConsent} from "./niza-consent.ts";
import {BLOCK_REASON,refusesReason} from "./niza-block-reason.ts";
import {retractsOrder} from "./niza-order-stop.ts";
import type {ReviewGateAudit} from "./niza-review-gates.ts";
import { saysYesToSave } from "./live-evolution-consent.ts";
import { emailFromInput, readEmailAloud } from "./spoken-email.ts";
// Regla de Niza: sin ventanas emergentes; confirmar por voz.
//
// El profesional trabaja con guantes y las manos ocupadas: cuando una acción la inicia Niza, nada puede quedar esperando
// un toque en la pantalla. Lo que antes era un cuadro «¿Lo autorizas?» ahora es una pregunta hablada:
//   1. Niza pide la acción sin confirmationId → no se hace nada y vuelve { needsVoiceConfirmation, question, confirmationId }.
//   2. Niza lee la pregunta en voz alta y espera. Si oye «sí», repite la misma llamada con ese confirmationId.
//   3. El confirmationId sirve una sola vez, solo para esa misma acción con los mismos datos, y vence en diez minutos
//      (eran dos: en el chat escrito el «sí» llegaba tarde y Niza volvía a preguntar; 23-dic-2026).
// Los cuadros propios de la app (window.confirm, alert, prompt y los AlertDialog) se interceptan mientras actúa Niza:
// su texto pasa a ser la pregunta hablada y la ventana no se muestra (o se cierra sola). Cuando el profesional toca la
// pantalla con el dedo, todo sigue igual que siempre.

export const VOICE_CONFIRM_TTL_MS = 10 * 60_000;
/** Tras una acción de Niza, la app puede preguntar algo después de una espera (por ejemplo al preparar un correo). */
export const VOICE_DIALOG_GRACE_MS = 8_000;

export const VOICE_CONFIRM_INSTRUCTION = "La orden del profesional ya autoriza: no agregues «¿lo hago?», «¿confirmas?» ni «¿lo guardo?». Llama la función y di qué quedó. Pregunta solo si falta un dato, no entendiste o la función lo pide. Sin ventanas emergentes; confirmar por voz: el profesional tiene guantes y nunca debe tocar la pantalla para aprobar. Si una función devuelve needsVoiceConfirmation, todavía no se hizo nada: si alreadyAsked espera sin repetir. Si no, lee question una vez y espera. Solo con un «sí» claro (sí, dale, hazlo, confirmo) repite la misma llamada, con los mismos datos, agregando confirmationId; con «no», «espera» o silencio no la repitas y di que no lo hiciste. Si la pregunta pide escribir algo (por ejemplo el motivo de un rechazo), repite la llamada con answer = lo que dictó. Nunca inventes un confirmationId ni lo uses para otra acción. Nunca le pidas que pulse «Aceptar», «Sí» o «Confirmar» en la pantalla. Si appNotice trae un aviso de la app, léelo.";

export const VOICE_CONFIRM_PROPERTY = {
  confirmationId: { type: "string", description: "Solo tras leer en voz alta la pregunta de needsVoiceConfirmation y oír un «sí» del profesional: el confirmationId que devolvió esa misma llamada. Nunca lo inventes." },
} as const;

type Pending = { key: string; question: string; expires: number; mobileClinicalTurn?: number };
const pending = new Map<string, Pending>();

const mobileClinicalWrites = new Set([
  "mark_teeth", "set_tooth_status", "set_tooth_surface", "save_periodontal_exam",
  "save_clinical_review", "save_reviewed_evolution", "append_clinical_evolution",
  "revise_existing_evolution", "remove_existing_evolution",
]);

/** Cambiar de ficha o rechazar la propuesta invalida también las ofertas anteriores. */
export function revokeVoiceQuestion(id:string){ pending.delete(id); }

export function clearMobileClinicalOffers(keepReview?:string) {
  for (const [id, offer] of pending) {
    if (id===keepReview) continue;
    if (mobileClinicalWrites.has(offer.key.split(":", 1)[0])) pending.delete(id);
  }
}

/** Registra en qué turno se ofreció la acción. No almacena el dictado ni la respuesta. */
export function mobileVoiceQuestions(turn: () => number): typeof askVoiceConfirmation {
  return (name, args, question, now) => {
    const offer = askVoiceConfirmation(name, args, question, now);
    const item = pending.get(offer.confirmationId);
    if (item && mobileClinicalWrites.has(name)) item.mobileClinicalTurn = turn();
    return offer;
  };
}

const replyWords = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g," ").trim().replace(/^(?:niza |por favor )+/,"");
// Lo que se cuenta de otra persona no es una negativa a Niza: «está en lista de espera», «ahora no puede venir»,
// «que no se aplicó flúor» (29-dic-2026). «No lo hagas», «no confirmes» y «espera» siguen deteniendo.
const aboutOthers=/\b(?:en|de) (?:la )?(?:(?:lista|sala) de )?espera\b|\b(?:ahora|todavia|aun) no (?:puede|pueden|viene|vienen|esta|estan|tiene|tienen|llega|llegan)\b|\b(?:que|porque|ya que) no (?:(?:se|le|me) )?(?:(?:puede|pueden|pudo|podra) \w+|aplico|hizo|hicieron|hace|hago)\b/g;
export function declinesClinicalWrite(text: string): boolean {
  if(universalConsent(text)==="deny")return true;
  const words = replyWords(text).replace(aboutOthers," ").replace(/ +/g," ").trim();
  return /^(?:no|no gracias|no por ahora|no todavia|no dejal[ao] asi|mejor no|despues|mas tarde|espera|esperate|alto|detente|cancela|cancelalo|cancelala)$/.test(words) ||
    /\b(?:todavia no|aun no|ahora no|espera|esperate|detente|dejalo pendiente|dejala pendiente)\b/.test(words) ||
    // «No, guárdala» repite la orden: en español la negativa usa otra forma («no la guardes»).
    /\b(?:no|nunca|jamas) (?!\w+[aei]l[ao]s?\b)(?:(?:no|la|lo|las|los|me|se|quiero|que|vayas|a|debes|por|favor) )*(?:guard|registr|marq|marc|anot|apli|confirm|anul|elimin|borr|hag|haga|cambi|modifi|corrij)\w*/.test(words) ||
    /\b(?:guard|registr|marc)\w* (?:despues|luego|mas tarde|manana)\b/.test(words);
}

/** Al ingresar o corregir datos, «no» suele ser contenido («no tiene teléfono», «no registra correo»). Solo retira la orden
 * lo que se le dice a Niza: «no lo registres», «no quiero ingresarlo», «cancela el ingreso», «detente». */
export function withdrawsDictation(text: string): boolean {
  const words = replyWords(text);
  return /^(?:espera|esperate|alto|mejor no|dejalo|dejala)$/.test(words) ||
    /\b(?:detente|cancela(?:lo|la)?|ahora no|todavia no|aun no|dejalo pendiente|dejala pendiente)\b/.test(words) ||
    /\b(?:no|nunca|jamas|ni) (?:(?:me|lo|la|los|las|le|se) )*(?:registres|ingreses|crees|guardes|anotes|agregues|hagas|sigas|completes|escribas|pongas|cambies|modifiques|corrijas|abras)\b/.test(words) ||
    /\bno (?:(?:lo|la|le) )?(?:quiero|vayas a|debes|hay que) (?:que )?(?:(?:lo|la|le) )?(?:registr|ingres|cre|guard|anot|agreg|hac|hag|segu|sig|complet|escrib|camb|modific)\w*/.test(words);
}

function confirmsClinicalWrite(name: string, text: string) {
  const decision=universalConsent(text);
  if(decision)return decision==="accept";
  const words = replyWords(text);
  if (name === "remove_existing_evolution" && /\b(?:guard|registr)\w*/.test(words)) return false;
  const saveEvolution = name === "save_clinical_review" || name === "save_reviewed_evolution" || name === "revise_existing_evolution";
  if (!saveEvolution && /\bevolucion\b/.test(words)) return false;
  if (saysYesToSave(words)) return true;
  const answer = words.replace(/^(?:si |dale |ok )/,"").replace(/ (?:por favor|porfa|gracias)$/,"");
  if (/^(?:confirm[ao]|confirmala|confirmalo|adelante|de acuerdo|afirmativo|procede|hazlo|hazlo ahora|esta bien)$/.test(answer)) return true;
  if (name === "mark_teeth" || name.startsWith("set_tooth_"))
    return /^(?:marca|marcala|marcalas|marcalo|marcalos|aplica|aplicalos|aplica los cambios)$/.test(answer);
  if (name === "remove_existing_evolution") return /^(?:anulala|eliminala|quitala)$/.test(answer);
  if (name === "save_periodontal_exam") return /^(?:guarda|registra)(?:lo| el examen(?: periodontal)?)?$/.test(answer);
  return saveEvolution && /^(?:guarda|registra)(?:la| la evolucion)?$/.test(answer);
}

/** Un código de confirmación identifica la pregunta, pero no sustituye la respuesta. */
export function mobileClinicalStop(name: string, args: Record<string,unknown>, turn: number, text: string, fresh: boolean, final: boolean, audit?:ReviewGateAudit) {
  if (!mobileClinicalWrites.has(name)) return;
  if (declinesClinicalWrite(aboutAction(name,text))) {
    audit?.("review_declined");
    clearMobileClinicalOffers();
    return {blocked:true,stopped:true,cancelled:true,executed:false,saved:false,
      message:"El profesional no autorizó este cambio. Conserva lo preparado y espera su instrucción."};
  }
  const offer = typeof args.confirmationId === "string" ? pending.get(args.confirmationId) : undefined;
  if (offer?.mobileClinicalTurn !== undefined && (fresh || !final || turn <= offer.mobileClinicalTurn || !text.trim())) {
    audit?.(fresh?"review_fresh_input":!final?"review_final_missing":turn<=offer.mobileClinicalTurn?"review_turn_same":"review_empty_reply");
    return {blocked:true,stopped:false,executed:false,saved:false,
      message:"Todavía no recibí respuesta a esa pregunta. Espera al profesional, sin repetir la acción."};
  }
  if (offer?.mobileClinicalTurn !== undefined && !confirmsClinicalWrite(name,text)) {
    audit?.("review_reply_not_affirmative");
    return {blocked:true,stopped:false,executed:false,saved:false,
      message:"No hubo una confirmación clara. Conserva la propuesta y aclara la respuesta antes de guardar."};
  }
}

/** Lo que identifica la acción: la función y sus datos, sin el propio confirmationId ni la respuesta dictada a lo que pidió escribir la app (orden de claves estable). */
export function voiceActionKey(name: string, args: Record<string, unknown>): string {
  // Solo el sobre lleva los datos de conversación. Una respuesta dentro de fields,
  // una lista o un formulario sí forma parte de lo que se propuso.
  const {confirmationId,confirmed,answer,...payload}=args??{};
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value as object).sort().map(key => [key, stable((value as Record<string, unknown>)[key])]))
    : value;
  return name + ":" + JSON.stringify(stable(payload));
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 36);

export type VoiceQuestion = { alreadyAsked?: true; needsVoiceConfirmation: true; done: false; pressed?: false; confirmationId: string; question: string; message: string };

/** Las mismas funciones de `declaresAnswer` (niza-declared-answer.ts), sin importarlo para no cerrar un ciclo. */
const reversibleAnswer = /^(?:create_agenda_block|remove_agenda_block|create_appointment|move_app_appointment|move_agenda_event)$/;
/** Registra la pregunta hablada para esta acción y devuelve lo que Niza debe decir. No ejecuta nada. */
export function askVoiceConfirmation(name: string, args: Record<string, unknown>, question: string, now = Date.now()): VoiceQuestion {
  for (const [id, item] of pending) if (item.expires <= now) pending.delete(id);
  const text = question.replace(/\s+/g, " ").trim().slice(0, 400) || "¿Lo hago?";
  const id = newId();
  pending.set(id, { key: voiceActionKey(name, args), question: text, expires: now + VOICE_CONFIRM_TTL_MS });
  if (name === "manage_clinic_operations" && args.action === "apply" && typeof args.reviewId === "string") {
    return { needsVoiceConfirmation:true, done:false, confirmationId:id, question:text,
      message:"Pregunta una vez. Con el sí usa manage_clinic_operations con action=apply, reviewId y confirmationId de esta respuesta. No repitas prepare ni agregues fields. Sin autorización no ejecutes." };
  }
  return {
    needsVoiceConfirmation: true, done: false, ...(name === "press_button" ? { pressed: false as const } : {}), confirmationId: id, question: text,
    message: "Todavía no lo hice. Pregunta en voz alta: «" + text + "» Si dice que sí, repite la misma llamada con confirmationId=" + id + (reversibleAnswer.test(name) && args.removeScope !== "series" ? " y professionalReply=accepts, aunque lo diga con otras palabras" : "") + ". Si dice que no, no lo hagas.",
  };
}

// Solo vincula una pregunta creada por la aplicación. La propuesta se reconstruye
// desde la clave privada ya normalizada, nunca desde argumentos repetidos por Live.
export function registeredQuestion(name:string,id:string,question:string,now=Date.now()){
  const item=pending.get(id);
  if(!item||item.expires<=now||item.question!==question||!item.key.startsWith(name+":"))return;
  const args=JSON.parse(item.key.slice(name.length+1)) as Record<string,unknown>;
  return {key:item.key,args:{...args,confirmationId:id}};
}

/** Consulta sin consumir. Una confirmación tardía siempre debe pasar después por takeVoiceConfirmation. */
export function expiredReviewQuestion(id:string,args:Record<string,unknown>,now=Date.now()){
  const offer=pending.get(id);
  return !!offer&&offer.expires<=now&&offer.key===voiceActionKey("save_clinical_review",args);
}
// Estado técnico de solo lectura. Un permiso ausente no permite distinguir si se consumió o revocó.
export function voicePermissionProblem(name:string,args:Record<string,unknown>,now=Date.now()):
  "review_confirmation_missing"|"review_permission_absent"|"review_permission_expired"|"review_permission_key"|undefined {
  if(typeof args.confirmationId!=="string")return "review_confirmation_missing";
  const offer=pending.get(args.confirmationId);
  if(!offer)return "review_permission_absent";
  if(!(offer.expires>now))return "review_permission_expired";
  if(offer.key!==voiceActionKey(name,args))return "review_permission_key";
}
export function pendingVoiceConfirmation(name:string,args:Record<string,unknown>,now=Date.now()):boolean {
  return voicePermissionProblem(name,args,now)===undefined;
}

// La pregunta ya fijó la fecha, el tramo y el alcance. La respuesta puede repetir
// la acción, pero no agregar otra fecha, un segundo destino o una condición.
function confirmsAgendaUnlock(text:string){
  if(/[¿?]/.test(text))return false;
  // «Sí, claro» y «sí, dale, hazlo» ya eran válidos. Las cortesías por
  // sí solas no autorizan. Dejar intactas las condiciones, horas y destinos.
  const reply=replyWords(text)
    .replace(/\b(?:claro que si|de acuerdo|confirmo el desbloqueo)\b/g,"si")
    .replace(/\b(?:por favor|porfa|muchas gracias|gracias|niza|ya|claro|correcto|exacto|perfecto|esta bien|eso)\b/g," ")
    .replace(/\s+/g," ").trim();
  const action=reply.replace(/^(?:(?:si|dale|confirmo|confirmado|afirmativo|hazlo|procede|adelante|ok|okey|okay)(?: |$))+/,"");
  if(!action)return !!reply;
  return /^(?:desbloquea(?:lo|la| el horario| la hora| la agenda)?|libera(?:lo|la| el horario| la hora)|(?:quita|retira|elimina|levanta)(?:lo| el bloqueo)|confirma el desbloqueo)$/.test(action);
}

/** En una reasociación excepcional no basta una orden suelta ni una respuesta a otra pregunta. */
export function lateVoiceAffirmation(name:string,text:string):boolean {
  if(/[¿?]/.test(text)||declinesClinicalWrite(text))return false;
  const decision=universalConsent(text);
  if(decision)return decision==="accept";
  if(name==="remove_agenda_block")return confirmsAgendaUnlock(text);
  if(mobileClinicalWrites.has(name))return confirmsClinicalWrite(name,text);
  // Cortesías alrededor de un asentimiento. No quitar condiciones, importes ni destinos.
  const words=replyWords(text).replace(/\b(?:por favor|porfa|muchas gracias|gracias|niza|claro)\b/g," ").replace(/\s+/g," ").trim();
  return /^(?:(?:si|confirmo|dale|de acuerdo|afirmativo|hazlo|procede|adelante|ok|okey|okay)(?: |$))+$/.test(words);
}

/** true solo si el confirmationId existe, no venció y es de esta misma acción con los mismos datos. Se usa una vez. */
export function takeVoiceConfirmation(name: string, args: Record<string, unknown>, now = Date.now()): boolean {
  const id = typeof args?.confirmationId === "string" ? args.confirmationId : "";
  if (!id) return false;
  const item = pending.get(id);
  if (!item) return false;
  pending.delete(id);
  return item.expires > now && item.key === voiceActionKey(name, args);
}

/**
 * Agendar con la orden completa (paciente, día, hora, duración y motivo) no repite «¿lo hago?» (13-dic-2026, un probador en el auto: «Niza pide
 * confirmar mucho»). La orden expresa del profesional ya autoriza crearla; la cita se relee después y se puede mover o cancelar
 * (esas dos sí piden el «sí» hablado). Si falta cualquiera de los cinco datos, sigue preguntando.
 */
export function appointmentMissingFields(args: Record<string, unknown>): string[] {
  const patient = (typeof args.fullName === "string" && args.fullName.trim().length > 1) || Number.isInteger(args.patientId);
  const day = typeof args.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.day);
  const time = typeof args.time === "string" && /^\d{1,2}:\d{2}$/.test(args.time.trim());
  const minutes = Number.isInteger(args.minutes) && Number(args.minutes) >= 10;
  const reason = typeof args.reason === "string" && args.reason.trim().length > 0;
  return [!patient ? "paciente" : "", !day ? "fecha" : "", !time ? "hora" : "", !minutes ? "duración" : "", !reason ? "motivo" : ""].filter(Boolean);
}
export function ordersAppointmentDirectly(name: string, args: Record<string, unknown>): boolean {
  // Sin box, la API solo ofrece opciones; no guarda nada. Los otros datos sí deben estar completos.
  return name === "create_appointment" && appointmentMissingFields(args).length === 0;
}

const isoDay = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const clock = (value: unknown) => typeof value === "string" && /^\d{1,2}:\d{2}$/.test(value.trim());
const positiveId = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
/**
 * La orden completa del profesional ya es la autorización (23-dic-2026, Luis: «que en todo aspecto Niza sea más resolutiva en voz y
 * chat, no tan burocrática»). Vale para agendar, mover una cita y corregir teléfono o correo: se pueden deshacer y el servidor los
 * relee; un cruce de horario se sigue avisando una vez (needsOverlapConfirmation; con su «sí», acceptOverlap). Cancelar, eliminar, cobrar, cambiar el RUT y lo clínico conservan su único «sí».
 */
export function orderIsEnough(name: string, args: Record<string, unknown>): boolean {
  if (name === "move_app_appointment") return positiveId(args.appointmentId) && positiveId(args.patientId) && isoDay(args.day) && clock(args.time);
  if (name === "move_agenda_event") return typeof args.agendaRef === "string" && !!args.agendaRef && isoDay(args.newDay) && clock(args.newTime);
  if (name === "update_patient_contact") return positiveId(args.patientId) && args.rut === undefined && args.documentType === undefined && args.documentCountry === undefined && [args.phone, args.email].some(value => typeof value === "string" && !!value.trim());
  return ordersAppointmentDirectly(name, args);
}

/** Escrituras que no borran, anulan ni cobran: se hacen con la orden del profesional, sin un segundo «sí» (14-dic-2026: estado y estrella de una cita). */
export const DIRECT_WRITES: ReadonlySet<string> = new Set(["set_appointment_status","set_agenda_block_reason"]);

/** Datos para enviar al servidor: sin el confirmationId (es solo de la conversación). */
export function withoutVoiceConfirmation<T extends Record<string, unknown>>(args: T): Omit<T, "confirmationId"> {
  const copy = { ...args };
  delete copy.confirmationId;
  return copy;
}

const fdi = (value: unknown) => { const n = Number(value); return Number.isInteger(n) && n >= 11 && n <= 85 ? `${Math.floor(n / 10)}.${n % 10}` : String(value ?? "?"); };
const who = (args: Record<string, unknown>) => typeof args.fullName === "string" && args.fullName.trim() ? " de " + args.fullName.trim() : "";
const when = (args: Record<string, unknown>) => {
  const day = typeof args.day === "string" ? args.day : "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const date = iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]))) : day;
  return [date && "el " + date, typeof args.time === "string" && args.time ? "a las " + args.time : ""].filter(Boolean).join(" ");
};
const place = (args: Record<string, unknown>) => [typeof args.box === "string" && args.box.trim() ? ", en " + args.box.trim() : "", typeof args.professional === "string" && args.professional.trim() ? ", con " + args.professional.trim() : ""].join("");
const SURFACES: Record<string, string> = { V: "vestibular", P: "palatina o lingual", M: "mesial", D: "distal", O: "oclusal o incisal" };

/** La pregunta hablada de cada cambio clínico que Niza hace por función (antes, un cuadro en pantalla con el JSON). */
export function describeLiveWrite(name: string, args: Record<string, unknown>): string {
  const status = typeof args.status === "string" ? args.status.replace(/_/g, " ") : "";
  const finding = args.finding && typeof args.finding === "object" ? args.finding as Record<string, unknown> : {};
  const condition = typeof finding.condition === "string" ? finding.condition.replace(/_/g, " ") : "";
  const depth = typeof finding.depth === "string" ? " (" + finding.depth.replace(/_/g, " ") + ")" : "";
  const contact = [typeof args.phone === "string" && "teléfono " + args.phone, typeof args.email === "string" && "correo " + readEmailAloud(emailFromInput(args.email)), typeof args.rut === "string" && (args.documentType === "pasaporte" ? "pasaporte " : "RUT ") + args.rut].filter(Boolean).join(", ");
  const reason = typeof args.reason === "string" && args.reason.trim() ? ", motivo " + args.reason.trim() : "";
  const minutes = Number.isInteger(args.minutes) ? ", " + args.minutes + " minutos" : "";
  switch (name) {
    case "set_tooth_status": {
      if (args.remove === true) return `Voy a quitar «${status || "ese estado"}» de la pieza ${fdi(args.toothFDI)}${who(args)}. ¿Lo hago?`;
      const extra = [typeof args.crownMaterial === "string" && args.crownMaterial ? "de " + args.crownMaterial + (typeof args.crownShade === "string" && args.crownShade ? ", color " + args.crownShade : "") : "", args.missingReason === "caries" ? "por caries" : args.missingReason === "other" ? "por otra causa" : ""].filter(Boolean).join(" ");
      return `Voy a dejar la pieza ${fdi(args.toothFDI)}${who(args)} como ${status || "el estado indicado"}${extra ? " " + extra : ""}. ¿Lo hago?`;
    }
    case "set_tooth_surface": return `Voy a marcar la cara ${SURFACES[String(args.surface)] ?? String(args.surface ?? "")} de la pieza ${fdi(args.toothFDI)}${who(args)} como ${condition || "el hallazgo indicado"}${depth}. ¿Lo hago?`;
    case "update_patient_contact": return `Voy a actualizar${who(args) ? " la ficha" + who(args) : " la ficha"}: ${contact || "los datos dictados"}. ¿Lo hago?`;
    case "create_agenda_block": return `Voy a bloquear ${String(args.boxName ?? "")} ${when(args)}, de ${String(args.start ?? "")} a ${String(args.end ?? "")}${reason}${args.repeat === "daily" ? ", todos los días hasta " + String(args.until ?? "") : args.repeat === "weekly" ? ", cada semana hasta " + String(args.until ?? "") : ""}. No voy a cancelar ni mover citas existentes. ¿Confirmas el bloqueo?`;
    case "remove_agenda_block": if (args.removeScope === "occurrence") return `Voy a liberar solo ${when({ day: args.occurrenceDay })}, de ${String(args.start ?? "")} a ${String(args.end ?? "")} en ${String(args.boxName ?? "")}${reason}. Los otros días de la serie siguen bloqueados. ¿Confirmas?`; return `Voy a retirar ${args.removeScope === "series" ? "toda la serie del bloqueo" : "el bloqueo"} de ${String(args.boxName ?? "")} ${when(args)}, de ${String(args.start ?? "")} a ${String(args.end ?? "")}${reason}${args.removeScope === "series" ? ", hasta " + String(args.until ?? "") : ""}. ¿Confirmas el desbloqueo?`;
    case "create_appointment": return `Voy a agendar${who(args) ? " a " + String(args.fullName).trim() : ""}${args.newPatient === true ? " (paciente nuevo)" : ""} ${when(args)}${minutes}${reason}${place(args)}${args.acceptOverlap === true ? ", aunque se cruza" : ""}. ¿Lo hago?`.replace(/\s+/g, " ");
    case "move_app_appointment": return `Voy a mover la cita${who(args)} al ${when(args).replace(/^el /, "")}${minutes}${place(args)}${args.acceptOverlap === true ? ", aunque se cruza" : ""}. ¿Lo hago?`.replace(/\s+/g, " ");
    case "cancel_app_appointment": return `Voy a cancelar la cita${who(args)}. ¿Lo hago?`;
    case "move_agenda_event": {
      const title = typeof args.title === "string" && args.title.trim() ? " de " + args.title.trim() : "";
      return `Voy a mover la cita${title} al ${when({ day: args.newDay, time: args.newTime }).replace(/^el /, "")}${minutes}. ¿Lo hago?`.replace(/\s+/g, " ");
    }
    case "cancel_agenda_event": {
      const title = typeof args.title === "string" && args.title.trim() ? " de " + args.title.trim() : "";
      const day = when(args);
      return args.action === "eliminar"
        ? `Voy a eliminar la cita${title}${day ? " del " + day.replace(/^el /, "") : ""} de la agenda y de Google Calendar. ¿Lo hago?`
        : `Voy a cancelar la cita${title}${day ? " del " + day.replace(/^el /, "") : ""}. ¿Lo hago?`;
    }
    default: return "¿Lo hago?";
  }
}

// ——— Cuadros de la app mientras actúa Niza ———

export type CapturedDialog = { kind: "confirm" | "alert" | "prompt"; text: string; answered: boolean };
type Mode = { approved: boolean; answer?: string; captured: CapturedDialog[] };

const activeModes = new Set<Mode>();
let graceUntil = 0;
let late: CapturedDialog[] = [];
let originals: { confirm: Window["confirm"]; alert: Window["alert"]; prompt: Window["prompt"] } | null = null;
let stopOnTouch: (() => void) | null = null;

const clean = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);

function restore() {
  if (!originals || typeof window === "undefined") return;
  Object.assign(window, originals);
  originals = null;
  stopOnTouch?.();
  stopOnTouch = null;
}

function capture(kind: CapturedDialog["kind"], text: unknown): { item: CapturedDialog; answer?: string } | null {
  let active: Mode | null = Array.from(activeModes).at(-1) ?? null;
  if (!active && Date.now() < graceUntil) {
    active = { approved: false, captured: late };
  }
  if (!active) { restore(); return null; }
  const expected=active.answer===undefined?"confirm":"prompt";
  const item: CapturedDialog = { kind, text: clean(text), answered: active.approved && kind===expected && !active.captured.some(previous => previous.answered) };
  active.captured.push(item);
  return { item, answer: active.answer };
}

function install() {
  if (originals || typeof window === "undefined" || typeof window.confirm !== "function") return;
  originals = { confirm: window.confirm, alert: window.alert, prompt: window.prompt };
  const saved = originals;
  window.confirm = (message?: string) => { const got = capture("confirm", message); return got ? got.item.answered : saved.confirm.call(window, message); };
  window.alert = (message?: unknown) => { if (!capture("alert", message)) saved.alert.call(window, message as string); };
  window.prompt = (message?: string, value?: string) => {
    const got = capture("prompt", message);
    if (!got) return saved.prompt.call(window, message, value);
    return got.item.answered && typeof got.answer === "string" && got.answer.trim() ? got.answer.trim().slice(0, 500) : null;
  };
  // Un toque real del profesional termina el modo voz: sus propios clics vuelven a mostrar los cuadros de siempre.
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    const touched = (event: Event) => { if (event.isTrusted && !activeModes.size) { graceUntil = 0; restore(); } };
    document.addEventListener("pointerdown", touched, true);
    document.addEventListener("keydown", touched, true);
    stopOnTouch = () => { document.removeEventListener("pointerdown", touched, true); document.removeEventListener("keydown", touched, true); };
  }
}

/**
 * Ejecuta una acción de Niza sin dejar que la app muestre ventanas. approved=true solo con el «sí» hablado ya oído:
 * entonces los confirm devuelven true; si no, devuelven false (la app no hace nada) y su texto queda para preguntar.
 */
export async function withVoiceDialogs<T>(approved: boolean, run: () => Promise<T>, answer?: string): Promise<{ result: T; dialogs: CapturedDialog[] }> {
  // Los diálogos del navegador son globales. Si dos llamadas coinciden no se puede atribuir el sí.
  if (activeModes.size) for (const pending of activeModes) pending.approved = false;
  const current: Mode = { approved: approved && !activeModes.size, answer, captured: [] };
  activeModes.add(current);
  install();
  try {
    const result = await run();
    return { result, dialogs: current.captured };
  } finally {
    activeModes.delete(current);
    if (!activeModes.size) {
      graceUntil = Date.now() + VOICE_DIALOG_GRACE_MS;
      // El permiso vence con la acción. Una pregunta tardía requiere otra decisión.
    }
  }
}

/** Preguntas o avisos que la app mostró después de que la función ya había respondido (se cancelaron sin ventana). */
export function takeLateVoiceDialogs(): CapturedDialog[] {
  const items = late;
  late = [];
  return items;
}

/** Lo que Niza debe saber de los cuadros que intentó abrir la app: la pregunta pendiente y los avisos. */
export function voiceDialogOutcome(dialogs: CapturedDialog[]): { question?: string; notice?: string; prompt?:boolean } {
  const dialog = dialogs.find(item => item.kind !== "alert" && !item.answered);
  const question = dialog?.text;
  const notice = dialogs.filter(item => item.kind === "alert").map(item => item.text).filter(Boolean).join(" ");
  return { ...(question ? { question: /[?¿]/.test(question) ? question : question + " ¿Lo hago?" } : {}), ...(notice ? { notice } : {}),
    ...(dialog?.kind==="prompt"?{prompt:true}:{}) };
}

// AlertDialog (Radix): la app abre su propia ventana de advertencia, por ejemplo «Vas a eliminar una cita».
const ALERT_DIALOG = '[role="alertdialog"], [data-slot="alert-dialog-content"]';
export const openAlertDialogs = (): Element[] => typeof document === "undefined" ? [] : Array.from(document.querySelectorAll(ALERT_DIALOG));

/**
 * Si la acción de Niza abrió un AlertDialog nuevo: con el «sí» ya oído pulsa su acción; sin él lo cierra con «Cancelar»
 * y devuelve su texto como pregunta hablada. Así la ventana no queda esperando un toque.
 */
export async function settleAlertDialog(before: Element[], approved: boolean, waitMs = 600): Promise<{ text: string; accepted: boolean } | null> {
  if (typeof document === "undefined") return null;
  // Se mira cada 100 ms y por última vez al cumplirse waitMs (antes se dormía 100 ms más tras la última mirada).
  for (let waited = 0; ; waited += 100) {
    const dialog = openAlertDialogs().find(element => !before.includes(element));
    if (dialog) {
      // El texto de la ventana sin el de sus botones («No, conservar», «Sí, eliminar»).
      let text = clean(dialog.textContent);
      for (const control of Array.from(dialog.querySelectorAll("button")).reverse()) {
        const label = clean(control.textContent);
        if (label && text.endsWith(label)) text = text.slice(0, -label.length).trim();
      }
      const button = dialog.querySelector<HTMLElement>(approved ? '[data-slot="alert-dialog-action"]' : '[data-slot="alert-dialog-cancel"]');
      button?.click();
      return { text, accepted: approved && !!button };
    }
    if (waited >= waitMs) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return null;
}

// Un «no» frena la acción que nombra, no la orden que lo acompaña (Luis, 26-dic-2026).
const genericControl=/^(?:click|press_button|press_key|complete_task)$/;
const namedActions:[RegExp,RegExp][]=[
  [/^(?:cancel|anul|elimin|borr|descart)/,/cancel|delete|discard|remove|^manage_|track_patient|coordinate_clinical_visit|^(?:edit|amend|revise|update|set)_|mark_teeth/],
  [/^(?:cobr|pagu)/,/payment|finance|complete_budget_treatment|manage_clinic_operations/],
  [/^(?:firm|emit)/,/^document_(?:issue|email|pdf|print)$/],
  [/^imprim/,/print|pdf/],
  [/^(?:envi|mand|reenvi)/,/email|digest_send|manage_clinic_operations|whatsapp/],
];
const negated=/\b(?:(?:pero|y) )?(?:no|nunca|jamas|ni) (?:(?:quiero que|quiero|vayas a|hay que|debes|por favor|me|lo|la|las|los|le|les|se) )*(canceles|cancelar|anules|anular|elimines|eliminar|borres|borrar|descartes|descartar|cobres|cobrar|pagues|pagar|firmes|firmar|emitas|emitir|imprimas|imprimir|envies|enviar|mandes|mandar|reenvies|reenviar)(?:lo|la|los|las)?\b(?: (?:todavia|aun|ahora|por ahora|por favor)(?! no\b))*/g;
const ordered=/\b(?:si|dale|ok|okey|confirmo|adelante|hazlo|haz|guarda|guardal[ao]s?|registra|registral[ao]s?|agenda|agendal[ao]s?|reserva|crea|creal[ao]s?|ingresa|ingresal[ao]s?|anota|marca|marcal[ao]s?|emite|emitel[ao]|corrige|cambia|mueve|prepara|imprime|envia)\b/;
// «No le cambies nada», «no hagas más preguntas»: junto a una orden, la limitan; no la retiran.
const limits=/\b(?:(?:pero|y) )?no (?:(?:me|le|les|lo|la|los|las|se) )*(?:hagas|cambies|modifiques|corrijas|agregues|anadas|quites|toques) (?:nada mas|otra cosa|mas (?:nada|preguntas|cambios))\b/g;
const untouched=/\b(?:(?:pero|y) )?no (?:(?:le|les|lo|la|los|las) )*(?:cambies|modifiques|corrijas|agregues|anadas|quites|toques) nada\b/g;
const otherAppointment=/\b(?:(?:pero|y) )?no (?:cambies|modifiques|toques) (?:el|la|los|las) (?:de|otr[oa]s?|demas)\b.*?(?= (?:y|pero|no|ni|nunca|mejor|espera|esperate|detente|alto|cancela|cancelal[ao]|dejal[ao]|todavia|aun|ahora)\b|$)/;
const emptyField=/\b(?:(?:pero|y) )?no (?:le )?(?:pongas|agregues|anotes|registres|escribas|completes) (?:(?:el|la|su|ningun|ninguna) )?(?:telefono|celular|correo|mail|email|rut|direccion|comuna|prevision|ocupacion|fecha de nacimiento)\b/g;
const editing=/^(?:edit|amend|revise|update|move|rename|manage|set|mark|fill|type|apply|choose|select)_/;
const reminderOrder=/^(.*?\b(?:recuerdame|recuerda que|(?:crea|creame|anota|anotame|agrega|pon|ponme|haz|hazme|programa|deja|dejame) (?:un|el|este) recordatorio))\b(.*)$/;
// Un retiro vale aunque lo siga una explicación («no lo crees, me equivoqué»); ante la duda, detiene.
const reminderWithdrawn=/\bno$|\b(?:esperate|detente|mejor no|ahora no|cancelal[ao]|dejal[ao]|olvidal[ao])\b|(?<!\b(?:de|me|te|le|nos|lo|la) )\bespera\b|\balto$|\b(?:no|nunca) (?:(?:quiero que|quiero|me) )*(?:(?:lo|la) (?:crees|generes|programes|guardes|registres|anotes|hagas)|(?:crear|guardar|anotar|registrar|programar)l[ao])\b|\b(?:no|nunca) (?:(?:quiero que|quiero|me) )*(?:crees|crear|generes|programes|programar|guardes|guardar|registres|registrar|anotes|anotar|hagas)(?: (?:el|ese|este|un|ningun) recordatorio\b|(?: (?:todavia|aun|ahora|por favor|gracias))*$)/;
// «No la guardaste, guárdala» reclama por lo que ya pasó y vuelve a pedirlo (26-dic-2026, 16:20): no es una negativa. Solo cuenta si
// después viene la orden. «No la guardes… guárdala» y un «no» aparte («No, la guardaste antes») siguen deteniendo.
const complaint=new RegExp(String.raw`\b(?:y )?(?:por que )?(?:(?:todavia|aun) )?no (?:(?:me|se|la|lo|las|los) )*(?:`+
  String.raw`(?:guard|registr|grab)(?:aste|aron|as)|(?<=\bse (?:(?:me|la|lo) )?)(?:guard|registr|grab)a|`+
  String.raw`(?:ha|has|han|habia|quedo|esta|estaba) (?:(?:sido|quedado) )?(?:guard|registr|grab)ad[ao])\b(?: (?:todavia|aun))?`+
  String.raw`(?=.*\b(?<!\b(?:no|negativa) )(?:guarda|registra|graba)(?:l[ao]s?)?\b)`,"g");
/** Quita los reclamos. Antes de perder tildes y comas, separa «guardó» (pasado) de «guardo» y marca el «no» que va solo. */
const withoutComplaint=(text:string)=>replyWords(text.normalize("NFC").replace(/(guard|registr|grab)ó(?!\p{L})/giu,"$1aron")
  .replace(/(?<!\p{L})no(?=\s*[,.;:!…])/giu,"negativa")).replace(complaint," ").replace(/\bnegativa\b/g,"no").replace(/ +/g," ").trim();
// «Guarda la evolución y agrega la 16 en el odontograma» son dos órdenes (27-dic-2026, Luis). «Agrega» no corrige la evolución.
// Solo se separan si nombra el odontograma y no hay una negativa ni un «pero» en esa parte.
const chartVerb="(?:(?:marca|anota|agrega|pon|actualiza|cambia|pinta)(?:me|le|l[ao]s?)*|(?:guarda|registra)(?= (?:(?:tambien|en) )*el odontograma))";
const link="(?:(?:y|e|despues|luego|tambien|ademas) )";
const chartLast=new RegExp(`^(.+?) (?:y )?(?:(?:despues|luego|tambien|ademas) )*(${chartVerb} .*\\bodontograma\\b.*)$`);
const chartFirst=new RegExp(`^(${chartVerb} .*\\bodontograma\\b.*?) ${link}+((?:guarda|registra)(?:l[ao])?\\b.*)$`);
const chartAlone=new RegExp(`^(?:(?:y|e|despues|luego|tambien|ademas|ahora|niza) )*${chartVerb} .*\\bodontograma\\b`);
// Después del verbo que abre la orden dental, cualquier otra corrección («corrige la fecha») puede ser de la evolución: no se separa.
const chartBreak=/\b(?:no|pero|espera\w*|mejor|detente|alto|cancel\w*|evolucion|nota|fecha|corrig\w*|corrij\w*|cambi\w*|agreg\w*|anad\w*|falt\w*|quit\w*|borr\w*|modific\w*|equivo\w*|error|incorrect\w*|descart\w*|otr[ao])\b/;
function twoOrders(said:string):{own:string;chart:string}|undefined{
  const last=chartLast.exec(said),first=last&&ordered.test(last[1])?undefined:chartFirst.exec(said);
  const found=first?{own:first[2],chart:first[1]}:last&&ordered.test(last[1])?{own:last[1],chart:last[2]}:undefined;
  return found&&!chartBreak.test(found.chart.replace(/^\S+/,""))?found:undefined;
}
/** «No, con odontograma» o «solo como texto» contesta cómo guardarla; no es un «no guardes». El odontograma se pregunta aparte. */
const chartAnswer=/^(?!no (?:la |lo |quiero )*(?:guard|registr))(?:(?:no|si|ya|bueno|dale|entonces|mejor|que|la|lo|quiero|guardal[ao]|guarda|hazl[ao]) )*(?:con (?:el |los cambios (?:en el |del ))?odontograma|(?:solo|solamente) (?:(?:como|el|en) )?texto(?: sin (?:el )?odontograma)?|sin (?:(?:tocar|modificar|cambiar) )?(?:el )?odontograma)(?: (?:por favor|nomas|gracias|niza|tambien))*$/;
/** Pidió marcar algo en el odontograma, solo o junto con guardar la evolución. */
export const asksChart=(text:string)=>{const said=replyWords(text);return !!twoOrders(said)||chartAlone.test(said)&&!/\b(?:no|nunca)\b/.test(said);};
/** Nombró algo del examen periodontal. */
export const asksPeriodontal=(text:string)=>/\b(?:periodon\w*|sondaj\w*|sangrado|supuracion|bolsas?|recesion\w*|movilidad|furca\w*|encias?|epb|milimetros?|mm)\b/.test(replyWords(text));
/** Lo que se dijo sobre esta acción, sin los «no» que limitan otra cosa: «guárdalo, no lo imprimas». */
export function aboutAction(tool:string,text:string):string{
  const words=replyWords(text);
  // «…, cancélalo» al final retira todo: la frase se evalúa entera.
  if(/\b(?:cancelal[ao]|dejal[ao]|olvidal[ao])$/.test(words))return text;
  let said=/\bno\b/.test(words)?withoutComplaint(text).replace(/\b(guard|registr|grab)aron\b/g,"$1o"):words;
  if(/^(?:create|update)_reminder$/.test(tool)){
    // «Recuérdame que no le cobres» dicta el contenido del aviso; solo un retiro del propio aviso lo detiene.
    const [,order,content]=reminderOrder.exec(said)??[];
    if(order&&!reminderWithdrawn.test(content.trim()))said=order;
  }
  // «No le falta nada, guárdala»: aprueba la propuesta tal como está.
  if(tool==="save_clinical_review"){
    const rest=said.replace(/\b(?:no (?:le )?(?:falta|cambies|corrijas|agregues|modifiques|hay que (?:cambiar|agregar|corregir)) nada(?: mas)?|sin (?:error|errores|cambios))\b/g," ").replace(/ +/g," ").trim();
    if(/\b(?:guarda|registra)(?:l[ao])?\b/.test(rest))said=rest;
  }
  if(tool==="save_clinical_review")said=chartAnswer.test(words)?"guardala":twoOrders(said)?.own??said;
  if(!genericControl.test(tool))said=said.replace(negated,(clause,action)=>
    namedActions.some(([verb,own])=>verb.test(action)&&!own.test(tool))?" ":clause);
  const limit=(pattern:RegExp)=>{said=said.replace(pattern,(clause,at)=>ordered.test(said.slice(0,at as number))?" ":clause);};
  limit(limits);
  if(!editing.test(tool))limit(untouched);
  if(tool==="create_appointment")limit(otherAppointment);
  if(tool==="fill_new_patient_form")limit(emptyField);
  said=said.replace(/ +/g," ").trim();
  return said===words?text:said+(/[¿?]/.test(text)?"?":"");
}

// La intención negativa se evalúa también con transcripción nativa, antes de reservar.
// Distinguir el verbo dirigido a Niza de datos como «no registra correo».
/** Retira esta orden, no otra: los bloqueos de agenda se juzgan por lo que se dice de bloquear. */
export const declinesAction=(tool:string,text:string)=>universalConsent(text)==="deny"?true:tool===BLOCK_REASON?refusesReason(text):tool==="create_agenda_block"?voiceWithdrawal(tool,"effect",text):
  declinesClinicalWrite(aboutAction(tool,text));
export function voiceWithdrawal(tool:string,kind:string,heard:string){
  if(kind==="read"||kind==="observation"||tool==="stop_ui_actions")return false;
  // El motivo puede llevar un «no» («no atiendo ese día»): solo lo retira negarse a darlo.
  if(tool===BLOCK_REASON)return refusesReason(heard);
  if((tool==="remove_agenda_block"||tool==="create_agenda_block")&&retractsOrder(heard))return true;
  if(tool==="create_agenda_block"){
    // «No, bloquea mañana» corrige y ordena, igual que al desbloquear; la prohibición es «no bloquees».
    const original=replyWords(heard.replace(/(?<!\p{L})no\s*[,.;:]\s*(?=bloqu[eé]a(?:me|l[oa])?(?!\p{L}))/giu,""));
    // «Bloquea el jueves, que no quiero agendar pacientes» explica el bloqueo. Lo retira solo lo que se refiere a bloquear.
    if(/\b(?:olvidal[ao]|me retracto|ya no quiero|todavia no|aun no|detente|esperate|cancelal[ao]|dejal[ao] asi)\b|(?<!\b(?:de|en|la) )\bespera\b|^(?:no|alto)$|\bno$/.test(original))return true;
    if(/\b(?:no|nunca|jamas|ni) (?:(?:lo|la|me|quiero|que|vayas|a|volver|vuelvas|debes|por favor) )*bloqu\w*|\b(?:mejor no|no lo hagas|no hagas nada)\b/.test(original))return true;
    const blocksNow=/\bbloque(?:a|ar|ame|alo|ala|es)\b/.test(original);
    // Un antecedente («ayer lo desbloqueamos») no es una orden de retirar.
    // La segunda acción solo se conserva si se dirige a otro día explícito.
    const release=/\b(?:desbloque(?:a|ar|ame|alo|ala|es)|quita el bloqueo|deja(?:lo)? libre)\b/;
    const block=/\bbloque(?:a|ar|ame|alo|ala|es)\b/;
    if(release.test(original)){
      const parts=original.split(/\s+y\s+(?=(?:luego |despues )?(?:desbloqu|bloqu|quita el bloqueo))/);
      const own=parts.find(p=>block.test(p)),other=parts.find(p=>release.test(p));
      const target=(p?:string)=>p?.match(/\b(?:hoy|manana|el (?:dia )?(?:0?[1-9]|[12]\d|3[01]))\b/)?.[0].replace(/^el (?:dia )?0?/,"");
      if(parts.length!==2||!own||!other||own===other||!target(own)||!target(other)||target(own)===target(other))return true;
    }
    if(blocksNow)return false;
  }
  // «No, desbloquea el jueves» corrige y ordena: la prohibición en español usa otra forma («no desbloquees»).
  if(tool==="remove_agenda_block")heard=heard.replace(/(?<!\p{L})no\s*[,.;:]\s*(?=(?:desbloqu[eé]a|lib[eé]ra|qu[ií]ta|[aá]bre|d[eé]ja)(?:me|l[oa])?(?!\p{L}))/giu,"");
  if(tool==="remove_agenda_block"&&/\b(?:no|nunca|jamas|ni) (?:(?:lo|la|quiero|que|vayas|a|debes|por favor) )*(?:desbloqu|liber|quit|retir|levant)\w*/.test(replyWords(heard)))return true;
  const text=aboutAction(tool,heard);
  const words=replyWords(text);
  if(!words)return false;
  const dictation=["fill_new_patient_form","fill_field","fill_form","type_text","update_patient_contact","intake_rut"].includes(tool);
  if(dictation&&words==="no"&&tool==="fill_new_patient_form")return false;
  if(dictation&&withdrawsDictation(text))return true;
  if(/^(?:no(?: gracias| por favor)?|mejor no|detente|alto|espera|cancelalo|cancelala)$/.test(words))
    return kind==="effect"||dictation;
  const verb=/\b(?:no|nunca|jamas|ni) (?:(?:quiero que|quiero|vayas a|hay que|debes|por favor|me|lo|la|las|los|le|se) )*(agendes|agendar|programes|programar|reserves|reservar|reagendes|muevas|mover|envies|enviar|mandes|mandar|reenvies|crees|crear|generes|guardes|guardar|registres|registrar|ingreses|ingresar|anotes|agregues|hagas|sigas|anules|elimines|borres|canceles|cobres|pagues|firmes|emitas|imprimas|descartes|cambies|modifiques|corrijas|marques|muestres|abras|completes|escribas|pongas|apliques)(?:lo|la|los|las)?\b/g;
  for(const match of words.matchAll(verb)){
    const action=match[1];
    const object=words.slice(match.index+match[0].length).trim();
    const control=/^(?:click|press_button|press_key)$/.test(tool);
    if(/^(?:agend|reagend|reserv|muevas|mover)/.test(action)){
      if(control||/appointment|agenda|coordinate_clinical_visit/.test(tool))return true;
      continue;
    }
    if(/^(?:crees|crear|generes|programes|programar)/.test(action)){
      if(!control&&/^(?:(?:el|un|ese) )?recordatorio\b/.test(object)&&!tool.includes("reminder"))continue;
      if(!control&&/^(?:(?:la|una|esa) )?cita\b/.test(object)&&!tool.includes("appointment")&&!tool.includes("agenda"))continue;
    }
    // «Guarda, pero no lo envíes» permite guardar y veta solo el envío.
    if(/^(?:envi|mand|reenvi)/.test(action)){
      if(kind==="effect"&&(control||["send_budget_email","send_appointment_email","document_email","digest_send","manage_clinic_operations"].includes(tool)))return true;
      continue;
    }
    if(action==="muestres"||action==="abras"){
      if(kind==="navigation"||/click|press_/.test(tool))return true;
      continue;
    }
    if(kind==="effect"||kind==="draft")return true;
  }
  return false;
}
