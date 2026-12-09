import { ensureFollowup } from "@/app/followup-db";
import {
  LIVE_MINUTES_PREF_KEY, LIVE_PERIOD_PREF_KEY, LIVE_SINCE_PREF_KEY, livePeriodStart, liveCreditStatus, normalizeLiveMinutes, normalizeLivePeriod,
  type LiveCreditPeriod, type LiveCreditStatus,
} from "@/lib/live-credit";

/** Crédito de minutos de Niza por usuario: tope y periodo en owner_prefs, uso en live_session_usage. */
export type LiveCredit = LiveCreditStatus & { period: LiveCreditPeriod; since: string | null };

const todayInSantiago = (now: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
}).format(now);

export async function readLiveCredit(ownerId: string, now = new Date()): Promise<LiveCredit> {
  const db = await ensureFollowup();
  // El crédito cuenta desde que se activó: las sesiones anteriores no descuentan minutos.
  await db.prepare("INSERT OR IGNORE INTO owner_prefs (owner_id, key, value, updated_at) VALUES (?, ?, ?, ?)")
    .bind(ownerId, LIVE_SINCE_PREF_KEY, now.toISOString(), now.toISOString()).run();
  const { results } = await db.prepare("SELECT key, value FROM owner_prefs WHERE owner_id = ? AND key IN (?, ?, ?)")
    .bind(ownerId, LIVE_MINUTES_PREF_KEY, LIVE_PERIOD_PREF_KEY, LIVE_SINCE_PREF_KEY).all<{ key: string; value: string }>();
  const pref = (key: string) => results.find(row => row.key === key)?.value;
  const limitMinutes = normalizeLiveMinutes(pref(LIVE_MINUTES_PREF_KEY));
  const period = normalizeLivePeriod(pref(LIVE_PERIOD_PREF_KEY));
  const since = livePeriodStart(period, todayInSantiago(now));
  const countFrom = pref(LIVE_SINCE_PREF_KEY) ?? now.toISOString();
  let used = 0;
  if (since) {
    const row = await db.prepare("SELECT SUM(billable_seconds) AS seconds FROM live_session_usage WHERE owner_id = ? AND day >= ? AND created_at >= ?")
      .bind(ownerId, since, countFrom).first<{ seconds: number | null }>();
    used = Number(row?.seconds) || 0;
  }
  return { ...liveCreditStatus(limitMinutes, used), period, since };
}

export async function saveLiveCredit(ownerId: string, minutes: unknown, period: unknown): Promise<{ limitMinutes: number; period: LiveCreditPeriod }> {
  const db = await ensureFollowup();
  const limitMinutes = normalizeLiveMinutes(minutes), value = normalizeLivePeriod(period), at = new Date().toISOString();
  const upsert = "INSERT INTO owner_prefs (owner_id, key, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
  await db.prepare(upsert).bind(ownerId, LIVE_MINUTES_PREF_KEY, String(limitMinutes), at).run();
  await db.prepare(upsert).bind(ownerId, LIVE_PERIOD_PREF_KEY, value, at).run();
  return { limitMinutes, period: value };
}
