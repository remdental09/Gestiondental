// Cron Trigger entry (see "triggers" in wrangler.cloudflare.jsonc). Times are UTC.
import { syncCalendarFromIcs, type CalendarSyncEnv } from "./calendar-sync";
import { runJob, type HealthDb } from "@/lib/cron-health";

export const LIVE_GUARD_CRON = "* * * * *";
export const CALENDAR_CRON = "0 11,16,21 * * *"; // 08/13/18 Chile (UTC-3)
export const BACKUP_CRON = "*/10 2 * * *"; // 23:00-23:50 Chile (UTC-3), a few fichas per run
// Revisión cada hora: lo pendiente (p. ej. una cuenta adicional recién conectada) no espera hasta la noche.
export const HOURLY_BACKUP_CRON = "20 * * * *";
// Respaldo automático en Google Drive en su propia invocación (cada 20 minutos): así no comparte con las demás tareas
// el tope de 1.000 consultas a D1 por invocación (incidente 22/23-11: el respaldo moría sin dejar constancia).
export const DRIVE_BACKUP_CRON = "10,30,50 * * * *";
// Cada 15 minutos: se leen los calendarios y, si la agenda cambió, se avisa al técnico en el momento.
export const AGENDA_CHANGES_CRON = "*/15 * * * *";

export async function runScheduled(cron: string, env: CalendarSyncEnv) {
  const db = env.DB as unknown as HealthDb;
  // Cada tarea queda registrada en cron_health (última ejecución, éxito y error) y en los logs del Worker.
  const job = <T,>(name: string, task: () => Promise<T>) => runJob(db, name, task);
  if(cron===LIVE_GUARD_CRON){
    const {sweepLiveGuards}=await import("./live-guard");
    const liveEnv=env as unknown as {DB:Parameters<typeof sweepLiveGuards>[0];OPENAI_API_KEY?:string};
    if(!liveEnv.OPENAI_API_KEY?.trim())return {skipped:"live key unavailable"};
    const { sweepLivePreviews } = await import("@/lib/dictation/live-transcription-server");
    await job("dictation-live-guard", () => sweepLivePreviews(liveEnv.DB as unknown as Parameters<typeof sweepLivePreviews>[0], liveEnv.OPENAI_API_KEY!.trim())).catch(() => undefined);
    return job("niza-live-guard",()=>sweepLiveGuards(liveEnv.DB,liveEnv.OPENAI_API_KEY!.trim()));
  }
  if (cron === CALENDAR_CRON) {
    const { syncGoogleCalendars } = await import("./drive-oauth");
    console.log("google-calendars", JSON.stringify(await job("google-calendars", () => syncGoogleCalendars())));
    const result = await job("calendar-sync", () => syncCalendarFromIcs(env));
    console.log("calendar-sync", JSON.stringify(result));
    return result;
  }
  if (cron === AGENDA_CHANGES_CRON) {
    const { syncGoogleCalendars, syncAppEventsFromGoogle, processPendingWrites } = await import("./drive-oauth");
    const { processAgendaBlockGoogleSync } = await import("./agenda-block-google");
    console.log("google-blocks", JSON.stringify(await job("google-blocks", () => processAgendaBlockGoogleSync())));
    // Primero se reintenta lo que no se pudo escribir en Google (cola «pendiente de sincronizar»).
    console.log("google-pending", JSON.stringify(await job("google-pending", () => processPendingWrites())));
    // Ida y vuelta: lo que se movió o borró directo en Google Calendar vuelve a la app (citas y próximos controles).
    console.log("google-two-way", JSON.stringify(await job("google-two-way", () => syncAppEventsFromGoogle())));
    console.log("google-calendars", JSON.stringify(await job("google-calendars", () => syncGoogleCalendars())));
    const { runAgendaChangeAlerts } = await import("./agenda-digest");
    const result = await job("agenda-changes", () => runAgendaChangeAlerts());
    console.log("agenda-changes", JSON.stringify(result));
    return result;
  }
  if (cron === BACKUP_CRON || cron === HOURLY_BACKUP_CRON) {
    if (cron === HOURLY_BACKUP_CRON) {
      const { sweepReceiptDrafts } = await import("@/lib/payment-receipt-cleanup");
      await job("payment-receipt-drafts",()=>sweepReceiptDrafts(env as unknown as Parameters<typeof sweepReceiptDrafts>[0]));
    }
    // Los calendarios de cada profesional también se refrescan cada hora (una lectura por calendario).
    if (cron === HOURLY_BACKUP_CRON) {
      const { syncGoogleCalendars } = await import("./drive-oauth");
      console.log("google-calendars", JSON.stringify(await job("google-calendars", () => syncGoogleCalendars())));
    }
    // Recordatorios de citas por correo: solo para quienes los activaron, desde su hora elegida (hora de Chile).
    if (cron === HOURLY_BACKUP_CRON) {
      const { runReminderCycle } = await import("./appointment-mail");
      console.log("appointment-reminders", JSON.stringify(await job("appointment-reminders", () => runReminderCycle())));
      // Avisos al clínico de respuestas de pacientes que Gmail no aceptó al momento.
      const { sendAnswerNotices } = await import("./appointment-mail");
      console.log("appointment-answer-notices", JSON.stringify(await job("appointment-answer-notices", () => sendAnswerNotices())));
      // Acuses de recibo de preingresos que Gmail no aceptó al momento (o enviados antes de conectar el correo de envío).
      const { sendIntakeReceipts } = await import("./intake-receipt-mail");
      console.log("intake-receipts", JSON.stringify(await job("intake-receipts", () => sendIntakeReceipts())));
    }
    // Citas prioritarias: correo al profesional según el ritmo que eligió en cada cita.
    if (cron === HOURLY_BACKUP_CRON) {
      const { runPriorityMails } = await import("./priority-mail");
      console.log("priority-mails", JSON.stringify(await job("priority-mails", () => runPriorityMails())));
    }
    // Agenda semanal por correo (técnico/TONS): una vez al día, solo para quienes la activaron.
    if (cron === HOURLY_BACKUP_CRON) {
      const { runAgendaDigests } = await import("./agenda-digest");
      console.log("agenda-digest", JSON.stringify(await job("agenda-digest", () => runAgendaDigests())));
    }
    // Revisión posterior de las evoluciones recientes (IA): unas pocas por hora, para que lo pendiente no espere a que alguien abra la app.
    if (cron === HOURLY_BACKUP_CRON) {
      const { runNoteAudits } = await import("./audit-notes");
      console.log("note-audits", JSON.stringify(await job("note-audits", () => runNoteAudits())));
    }
    // Respaldo nocturno a un bucket R2 separado: copia de D1 (una vez al día) e imágenes nuevas por tramos.
    if (cron === BACKUP_CRON) {
      const { runNightlyBackup } = await import("@/lib/nightly-backup");
      console.log("nightly-backup", JSON.stringify(await job("nightly-backup", () => runNightlyBackup(env as unknown as Parameters<typeof runNightlyBackup>[0]))));
    }
    return null;
  }
  if (cron === DRIVE_BACKUP_CRON) {
    const { runScheduledDriveBackup } = await import("./drive-oauth");
    const result = await job("drive-backup", () => runScheduledDriveBackup());
    console.log("drive-backup", JSON.stringify(result));
    return result;
  }
  console.warn("cron sin tarea", cron);
  return null;
}
