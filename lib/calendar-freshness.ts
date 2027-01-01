/**
 * Desde cuándo está al día la agenda leída de Google Calendar. Un calendario conectado y sin citas
 * no deja filas en `calendar_events`: la señal de conexión es la última lectura correcta de la cuenta.
 */
export const CALENDAR_SYNC_STATE_SQL = "SELECT google_sub, last_sync_at, ok FROM google_calendar_connections WHERE owner_id = ?";

export type CalendarSyncState = { google_sub: string; last_sync_at: string | null; ok: number };

/** La cobertura es independiente de la última importación de citas. */
export function agendaCoverage(accounts: ReadonlyArray<CalendarSyncState> | null): "unknown" | "none" | "partial" | "complete" {
  if (!accounts) return "unknown";
  if (!accounts.length) return "none";
  return accounts.every(a => a.ok === 1 && !!a.last_sync_at && Number.isFinite(Date.parse(a.last_sync_at))) ? "complete" : "partial";
}

/**
 * @param accounts cuentas conectadas, o `null` si no se pudieron consultar (se usan solo las citas).
 * Las citas de una cuenta ya desconectada (calendario `g:<cuenta>:…`) no cuentan como agenda conectada.
 */
export function agendaSyncedAt(events: ReadonlyArray<{ calendarId: string; importedAt: string | null }>, accounts: ReadonlyArray<CalendarSyncState> | null): string | null {
  // Solo se puede afirmar cobertura de todas las cuentas hasta la lectura más antigua.
  if (accounts?.length && agendaCoverage(accounts) === "complete") {
    return accounts.map(a => a.last_sync_at!).reduce((oldest, at) => Date.parse(at) < Date.parse(oldest) ? at : oldest);
  }
  if (accounts && accounts.length > 1) return null;
  const connected = accounts && accounts.map(account => "g:" + account.google_sub + ":");
  const stamps = [
    ...events.filter(e => !connected || !e.calendarId.startsWith("g:") || connected.some(prefix => e.calendarId.startsWith(prefix))).map(e => e.importedAt),
    ...(accounts ?? []).filter(account => account.ok).map(account => account.last_sync_at),
  ];
  return stamps.reduce<string | null>((latest, at) => (at && Number.isFinite(Date.parse(at)) && (!latest || Date.parse(at) > Date.parse(latest)) ? at : latest), null);
}
