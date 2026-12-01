/**
 * Desde cuándo está al día la agenda leída de Google Calendar. Un calendario conectado y sin citas
 * no deja filas en `calendar_events`: la señal de conexión es la última lectura correcta de la cuenta.
 */
export const CALENDAR_SYNC_STATE_SQL = "SELECT google_sub, last_sync_at, ok FROM google_calendar_connections WHERE owner_id = ?";

export type CalendarSyncState = { google_sub: string; last_sync_at: string | null; ok: number };

/**
 * @param accounts cuentas conectadas, o `null` si no se pudieron consultar (se usan solo las citas).
 * Las citas de una cuenta ya desconectada (calendario `g:<cuenta>:…`) no cuentan como agenda conectada.
 */
export function agendaSyncedAt(events: ReadonlyArray<{ calendarId: string; importedAt: string | null }>, accounts: ReadonlyArray<CalendarSyncState> | null): string | null {
  const connected = accounts && accounts.map(account => "g:" + account.google_sub + ":");
  const stamps = [
    ...events.filter(e => !connected || !e.calendarId.startsWith("g:") || connected.some(prefix => e.calendarId.startsWith(prefix))).map(e => e.importedAt),
    ...(accounts ?? []).filter(account => account.ok).map(account => account.last_sync_at),
  ];
  return stamps.reduce<string | null>((latest, at) => (at && (!latest || at > latest) ? at : latest), null);
}
