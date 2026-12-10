import { loadConfirmations } from "@/app/appointment-confirmations-db";
import { confirmedOwnByMail, sentReminders } from "@/app/appointment-mail-db";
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
  /** Fuentes que no se pudieron leer: sus citas no se pueden dar por «sin confirmar» ni «sin estrella». */
  unavailable: ("confirmaciones" | "correos" | "whatsapp" | "prioritarias")[];
};

export async function loadAgendaSignals(ownerId: string, today: string): Promise<AgendaSignals> {
  const unavailable: AgendaSignals["unavailable"] = [];
  const read = <T>(source: AgendaSignals["unavailable"][number], promise: Promise<T>, empty: T) =>
    promise.catch(() => { if (!unavailable.includes(source)) unavailable.push(source); return empty; });
  const [byCalendar, ownByMail, whatsapp, sent, priorities] = await Promise.all([
    read("confirmaciones", loadConfirmations(ownerId), {} as Record<number, string>),
    read("correos", confirmedOwnByMail(ownerId), {} as Record<number, string>),
    read("whatsapp", loadWhatsAppAnswers(ownerId).then(answers => answers.confirmed), {} as Record<number, string>),
    read("correos", sentReminders(ownerId), {} as Record<number, string>),
    read("prioritarias", listPriorities(ownerId, today), [] as PriorityItem[]),
  ]);
  if (unavailable.length) console.warn("agenda de Niza: fuentes sin leer", unavailable.join(", "));
  return { confirmed: { ...byCalendar, ...ownByMail, ...whatsapp }, sent, priorities, unavailable };
}
