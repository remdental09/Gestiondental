import { readAllocatedCredit, type AllocationDb } from "./niza-allocation-db";
import { env } from "cloudflare:workers";
import { ensureFollowup } from "@/app/followup-db";
import {
  LIVE_MINUTES_PREF_KEY, LIVE_PERIOD_PREF_KEY, LIVE_SINCE_PREF_KEY, livePeriodStart, liveCreditStatus, normalizeLiveMinutes, normalizeLivePeriod,
  type LiveCreditPeriod, type LiveCreditStatus,
} from "@/lib/live-credit";

/**
 * Crédito de minutos de Niza por usuario. El tope y el periodo los fija solo el desarrollador y valen para todas
 * las cuentas (fila global de owner_prefs); cada usuario cuenta su uso en live_session_usage desde su activación.
 */
export const LIVE_GLOBAL_OWNER = "__speakdent_global__";
export type LiveCredit = LiveCreditStatus & { period: LiveCreditPeriod; since: string | null; totalSeconds?: number; blocked?: boolean };

const todayInSantiago = (now: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
}).format(now);

export async function readLiveCredit(ownerId: string, now = new Date()): Promise<LiveCredit> {
  const allocationDb = (env as unknown as { DB?: AllocationDb }).DB;
  if (!allocationDb) throw Error("database_unavailable");
  const allocated = await readAllocatedCredit(allocationDb, ownerId, now.getTime());
  if (allocated) return allocated;
  const db = await ensureFollowup();
  // El crédito cuenta desde que se activó: las sesiones anteriores no descuentan minutos.
  await db.prepare("INSERT OR IGNORE INTO owner_prefs (owner_id, key, value, updated_at) VALUES (?, ?, ?, ?)")
    .bind(ownerId, LIVE_SINCE_PREF_KEY, now.toISOString(), now.toISOString()).run();
  const { results } = await db.prepare("SELECT owner_id, key, value FROM owner_prefs WHERE (owner_id = ? AND key IN (?, ?)) OR (owner_id = ? AND key = ?)")
    .bind(LIVE_GLOBAL_OWNER, LIVE_MINUTES_PREF_KEY, LIVE_PERIOD_PREF_KEY, ownerId, LIVE_SINCE_PREF_KEY).all<{ owner_id: string; key: string; value: string }>();
  const pref = (key: string) => results.find(row => row.key === key && row.owner_id === (key === LIVE_SINCE_PREF_KEY ? ownerId : LIVE_GLOBAL_OWNER))?.value;
  const limitMinutes = normalizeLiveMinutes(pref(LIVE_MINUTES_PREF_KEY));
  const period = normalizeLivePeriod(pref(LIVE_PERIOD_PREF_KEY));
  const since = livePeriodStart(period, todayInSantiago(now));
  const countFrom = pref(LIVE_SINCE_PREF_KEY) ?? now.toISOString();
  let used = 0;
  if (since) {
    const [row, fallback] = await Promise.all([
      db.prepare("SELECT SUM(billable_seconds) AS seconds FROM live_session_usage WHERE owner_id = ? AND day >= ? AND created_at >= ?")
        .bind(ownerId, since, countFrom).first<{ seconds: number | null }>(),
      // El tiempo estimado de sesiones sin cierre del proveedor se cuenta por separado.
      db.prepare("SELECT SUM(MAX(0,e.fallback_seconds-u.billable_seconds)) AS seconds FROM live_session_efficiency e JOIN live_session_usage u ON u.session_id=e.session_id AND u.owner_id=e.owner_id WHERE u.owner_id=? AND u.day>=? AND u.created_at>=? AND u.status!='final' AND e.fallback_seconds>0").bind(ownerId,since,countFrom).first<{seconds:number|null}>(),
    ]);
    used = (Number(row?.seconds) || 0)+(Number(fallback?.seconds)||0);
  }
  return { ...liveCreditStatus(limitMinutes, used), period, since };
}

/** Solo el desarrollador: fija el tope para todas las cuentas. */
export async function saveLiveCredit(minutes: unknown, period: unknown): Promise<{ limitMinutes: number; period: LiveCreditPeriod }> {
  const db = await ensureFollowup();
  const limitMinutes = normalizeLiveMinutes(minutes), value = normalizeLivePeriod(period), at = new Date().toISOString();
  const upsert = "INSERT INTO owner_prefs (owner_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
  await db.prepare(upsert).bind(LIVE_GLOBAL_OWNER, LIVE_MINUTES_PREF_KEY, String(limitMinutes), at).run();
  await db.prepare(upsert).bind(LIVE_GLOBAL_OWNER, LIVE_PERIOD_PREF_KEY, value, at).run();
  return { limitMinutes, period: value };
}
