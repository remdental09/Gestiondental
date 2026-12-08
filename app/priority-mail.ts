import { buildRawMessage } from "@/lib/appointment-mail";
import { chileDay } from "@/lib/chile-day";
import { duePriorityMails, isPriorityMailWindow, priorityMail } from "@/lib/priority";
import { getSender } from "@/app/appointment-mail-db";
import { loadProfile } from "@/app/clinician-profile-db";
import { sendMailWithSender } from "@/app/drive-oauth";
import { listPriorities, notePriorityMails, priorityOwners, sentPriorityMails } from "@/app/priority-db";

/**
 * Correo de la mañana con las citas prioritarias que ya hay que preparar. Llega al correo de envío que el profesional
 * conectó (a sí mismo); sin correo conectado no se envía nada.
 */
export async function runPriorityMails(now = new Date()) {
  if (!isPriorityMailWindow(now)) return [];
  const today = chileDay(now.toISOString());
  const out: Array<{ ownerId: string; detail: string }> = [];
  for (const owner of await priorityOwners()) {
    try {
      const sender = await getSender(owner);
      if (!sender) { out.push({ ownerId: owner, detail: "sin correo de envío" }); continue; }
      const due = duePriorityMails(await listPriorities(owner, today), today, await sentPriorityMails(owner));
      if (!due.length) continue;
      const clinic = (await loadProfile(owner).catch(() => null))?.clinicName || undefined;
      await sendMailWithSender(sender, buildRawMessage({ from: sender.google_email, fromName: clinic, to: sender.google_email, ...priorityMail(due, today, clinic) }));
      await notePriorityMails(owner, due, now);
      out.push({ ownerId: owner, detail: `enviado: ${due.length}` });
    } catch (error) {
      out.push({ ownerId: owner, detail: "Error: " + (error instanceof Error ? error.message.slice(0, 160) : "no se pudo enviar") });
    }
  }
  return out;
}
