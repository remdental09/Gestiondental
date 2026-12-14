import { loadConfirmations } from "@/app/appointment-confirmations-db";
import { confirmedByMail, declinedEvents, sentReminders } from "@/app/appointment-mail-db";
import { loadWhatsAppAnswers } from "@/app/whatsapp-answers-db";
import { listPriorities } from "@/app/priority-db";
import type { PriorityItem } from "@/lib/priority";

/**
 * Lo que la agenda semanal muestra encima de cada cita y que no está en su estado: respuesta del paciente al correo o al
 * enlace de WhatsApp («✓ Confirmada»), correo enviado sin respuesta y estrella de prioritaria. Ids como en la agenda:
 * negativo = cita de la ficha (-appointments.id), positivo = evento de Google Calendar (calendar_events.id).
 * Cada fuente falla por separado: si una tabla no existe, las demás se siguen leyendo.
 */
export type AgendaSignals = {
  confirmed: Record<number, string>; sent: Record<number, string>; priorities: PriorityItem[];
  /** Por dónde confirmó: el botón del correo o el enlace de WhatsApp (lo demás en confirmed se marcó a mano). */
  byMail: Record<number, string>; byWhatsApp: Record<number, string>;
  /** Por dónde avisó que no viene: el botón del correo o el enlace de WhatsApp (mismos ids). */
  declinedByMail?: number[]; declinedByWhatsApp?: number[];
  /** Fuentes que no se pudieron leer: sus citas no se pueden dar por «sin confirmar» ni «sin estrella». */
  unavailable: ("confirmaciones" | "correos" | "whatsapp" | "prioritarias")[];
};

export async function loadAgendaSignals(ownerId: string, today: string): Promise<AgendaSignals> {
  const unavailable: AgendaSignals["unavailable"] = [];
  const read = <T>(source: AgendaSignals["unavailable"][number], promise: Promise<T>, empty: T) =>
    promise.catch(() => { if (!unavailable.includes(source)) unavailable.push(source); return empty; });
  const [byCalendar, byMail, whatsappAnswers, sent, priorities, mailDeclined] = await Promise.all([
    read("confirmaciones", loadConfirmations(ownerId), {} as Record<number, string>),
    read("correos", confirmedByMail(ownerId), {} as Record<number, string>),
    read("whatsapp", loadWhatsAppAnswers(ownerId), { confirmed: {} as Record<number, string>, confirmedAt: {} as Record<number, string>, declined: [] as number[] }),
    read("correos", sentReminders(ownerId), {} as Record<number, string>),
    read("prioritarias", listPriorities(ownerId, today), [] as PriorityItem[]),
    read("correos", declinedEvents(ownerId), [] as number[]),
  ]);
  if (unavailable.length) console.warn("agenda de Niza: fuentes sin leer", unavailable.join(", "));
  // De byMail solo cuentan como confirmación las citas propias (ids negativos), que no están en appointment_confirmations; en los
  // eventos de Google manda esa tabla (si el equipo desmarcó la cita, el «sí» del correo solo indica el canal).
  const whatsapp = whatsappAnswers.confirmed;
  const ownByMail = Object.fromEntries(Object.entries(byMail).filter(([id]) => Number(id) < 0));
  return { confirmed: { ...byCalendar, ...ownByMail, ...whatsapp }, byMail, byWhatsApp: whatsappAnswers.confirmedAt, declinedByMail: mailDeclined, declinedByWhatsApp: whatsappAnswers.declined, sent, priorities, unavailable };
}
