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
export type AgendaSignals = { confirmed: Record<number, string>; sent: Record<number, string>; priorities: PriorityItem[] };

export async function loadAgendaSignals(ownerId: string, today: string): Promise<AgendaSignals> {
  const [byCalendar, ownByMail, whatsapp, sent, priorities] = await Promise.all([
    loadConfirmations(ownerId).catch(() => ({} as Record<number, string>)),
    confirmedOwnByMail(ownerId).catch(() => ({} as Record<number, string>)),
    loadWhatsAppAnswers(ownerId).then(answers => answers.confirmed).catch(() => ({} as Record<number, string>)),
    sentReminders(ownerId).catch(() => ({} as Record<number, string>)),
    listPriorities(ownerId, today).catch(() => [] as PriorityItem[]),
  ]);
  return { confirmed: { ...byCalendar, ...ownByMail, ...whatsapp }, sent, priorities };
}
