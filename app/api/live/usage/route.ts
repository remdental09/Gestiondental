import {developerVoiceMetrics} from "@/lib/developer-voice-metrics";
import { isAllocatedSession, type AllocationDb } from "@/app/niza-allocation-db";
import { env } from "cloudflare:workers";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { trackAi } from "@/app/ai-guard";
import { estimateLiveCostMicros, GPT_LIVE_MODEL, isSpeakDentLiveModel, normalizeLiveUsage } from "@/lib/live-usage";
import { readLiveCredit, saveLiveCredit } from "@/app/live-credit-db";
import { isDeveloperEmail } from "@/lib/developer-dashboard";

const isDeveloper = (email: string | null | undefined) => isDeveloperEmail(email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS);

export const runtime = "edge";
export const dynamic = "force-dynamic";

type LiveDb = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
      run(): Promise<{ meta?: { changes?: number } }>;
    };
  };
};
const dbFromEnv = () => (env as unknown as { DB?: LiveDb }).DB;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const dateInSantiago = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);

function currentMonthRange(now: Date) {
  const day = dateInSantiago(now);
  const month = day.slice(0, 7);
  const [year, number] = month.split("-").map(Number);
  const nextMonth = number === 12 ? String(year + 1) + "-01" : String(year) + "-" + String(number + 1).padStart(2, "0");
  return { month, from: month + "-01", to: nextMonth + "-01" };
}

async function officialOrganizationCost(adminKey: string, month: string, now: Date): Promise<{ amountUsd: number; currency: string } | null> {
  const [year, monthNumber] = month.split("-").map(Number);
  const startTime = Math.floor(Date.UTC(year, monthNumber - 1, 1) / 1000);
  const endTime = Math.floor(Date.UTC(year, monthNumber, 1) / 1000);
  const amountByModel = { amountUsd: 0, currency: "usd" };
  let page: string | null = null;
  let pages = 0;
  do {
    const url = new URL("https://api.openai.com/v1/organization/costs");
    url.searchParams.set("start_time", String(startTime));
    url.searchParams.set("end_time", String(Math.min(endTime, Math.floor(now.getTime() / 1000))));
    url.searchParams.set("bucket_width", "1d");
    url.searchParams.set("limit", "180");
    url.searchParams.set("group_by", "line_item");
    if (page) url.searchParams.set("page", page);
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + adminKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as {
      data?: Array<{ results?: Array<{ amount?: { value?: number; currency?: string }; model?: string | null }> }>;
      has_more?: boolean;
      next_page?: string | null;
    };
    for (const bucket of payload.data ?? []) {
      for (const result of bucket.results ?? []) {
        if (!isSpeakDentLiveModel(result.model)) continue;
        amountByModel.amountUsd += Number(result.amount?.value) || 0;
        if (typeof result.amount?.currency === "string") amountByModel.currency = result.amount.currency;
      }
    }
    page = payload.has_more && typeof payload.next_page === "string" ? payload.next_page : null;
    pages += 1;
  } while (page && pages < 10);
  return amountByModel;
}

/** Resumen mensual: estimación por sesión de SpeakDent y, si hay Admin API key, gasto facturado en la organización. */
export async function GET(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  const developerView = new URL(request.url).searchParams.get("view") === "developer";
  if (developerView && !isDeveloper(user.email)) return json({ error: "Acceso no permitido." }, 403);
  const db = dbFromEnv();
  if (!db) return json({ error: "La base de datos no está disponible." }, 503);

  const now = new Date();
  const { month, from, to } = currentMonthRange(now);
  try {
    const summary = await db.prepare(
      "SELECT COUNT(*) AS sessions, SUM(CASE WHEN status = 'final' THEN 1 ELSE 0 END) AS finalized, SUM(billable_seconds) AS seconds, SUM(active_seconds) AS active_seconds, SUM(standby_seconds) AS standby_seconds, SUM(estimated_cost_micros) AS estimated_cost_micros FROM live_session_usage WHERE owner_id = ? AND day >= ? AND day < ?",
    ).bind(personalIdOf(user), from, to).first<{
      sessions: number; finalized: number; seconds: number; active_seconds: number; standby_seconds: number; estimated_cost_micros: number;
    }>();
    const recent = await db.prepare(
      "SELECT session_id, created_at, finalized_at, billable_seconds, active_seconds, standby_seconds, estimated_cost_micros, status, close_reason FROM live_session_usage WHERE owner_id = ? AND day >= ? AND day < ? ORDER BY created_at DESC LIMIT 12",
    ).bind(personalIdOf(user), from, to).all<{
      session_id: string; created_at: string; finalized_at: string; billable_seconds: number; active_seconds: number; standby_seconds: number; estimated_cost_micros: number; status: string; close_reason: string;
    }>();

    const accountUsage=developerView?await developerVoiceMetrics(db,(env as unknown as {DEVELOPER_EMAILS?:string}).DEVELOPER_EMAILS,dateInSantiago(now)).catch(()=>null):undefined;
    const efficiency=developerView?await db.prepare("SELECT COUNT(*) AS measured,SUM(observed_seconds) AS observed,SUM(speech_seconds) AS speech,SUM(work_seconds) AS work,SUM(quiet_seconds) AS quiet,SUM(CASE WHEN (e.fallback_seconds>0 OR u.status='unconfirmed') AND u.status!='final' THEN 1 ELSE 0 END) AS unconfirmed FROM live_session_efficiency e JOIN live_session_usage u ON e.session_id=u.session_id AND e.owner_id=u.owner_id WHERE u.day>=? AND u.day<?").bind(from,to).first<{measured:number;observed:number;speech:number;work:number;quiet:number;unconfirmed:number}>():null;
    const adminKey = (env as unknown as { OPENAI_ADMIN_KEY?: string }).OPENAI_ADMIN_KEY?.trim();
    let official: { amountUsd: number; currency: string } | null = null;
    if (adminKey && developerView) official = await officialOrganizationCost(adminKey, month, now).catch(() => null);
    const credit = await readLiveCredit(personalIdOf(user), now).catch(() => null);
    return json({
      credit,
      efficiency:efficiency?{measured:Number(efficiency.measured)||0,observed:Number(efficiency.observed)||0,speech:Number(efficiency.speech)||0,work:Number(efficiency.work)||0,quiet:Number(efficiency.quiet)||0,unconfirmed:Number(efficiency.unconfirmed)||0}:null,
      canEditCredit: developerView,
      accountUsage,
      model: GPT_LIVE_MODEL,
      month,
      rates: { activeUsdPerMinute: 0.05, standbyUsdPerMinute: 0.02 },
      appEstimate: {
        sessions: Number(summary?.sessions) || 0,
        finalized: Number(summary?.finalized) || 0,
        seconds: Number(summary?.seconds) || 0,
        activeSeconds: Number(summary?.active_seconds) || 0,
        standbySeconds: Number(summary?.standby_seconds) || 0,
        amountUsd: (Number(summary?.estimated_cost_micros) || 0) / 1_000_000,
      },
      officialOrganizationCost: developerView ? official : null,
      officialCostConfigured: Boolean(adminKey && developerView),
      recentSessions: recent.results.map(row => ({
        createdAt: row.created_at,
        finalizedAt: row.finalized_at,
        seconds: Number(row.billable_seconds) || 0,
        activeSeconds: Number(row.active_seconds) || 0,
        standbySeconds: Number(row.standby_seconds) || 0,
        amountUsd: (Number(row.estimated_cost_micros) || 0) / 1_000_000,
        status: row.status,
        closeReason: row.close_reason,
      })),
    });
  } catch {
    return json({ error: "No se pudo leer el uso de GPT-Live." }, 500);
  }
}

/** Fija el crédito de minutos de Niza para todas las cuentas (por defecto 60 al mes). Solo el desarrollador. */
export async function PUT(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (!isDeveloper(user.email)) return json({ error: "Solo el desarrollador fija los minutos de Niza." }, 403);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Solicitud inválida." }, 400);
  const input = body as Record<string, unknown>;
  try {
    await saveLiveCredit(input.minutes, input.period);
    return json({ saved: true, credit: await readLiveCredit(personalIdOf(user)) });
  } catch {
    return json({ error: "No se pudieron guardar los minutos de Niza." }, 500);
  }
}

/** Persiste el último evento acumulado de uso; el evento session.closed confirma el cierre. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user?.userId) return json({ error: "Inicia sesión." }, 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Envía el uso en JSON." }, 415);
  const db = dbFromEnv();
  if (!db) return json({ error: "La base de datos no está disponible." }, 503);

  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Solicitud inválida." }, 400);
  const input = body as Record<string, unknown>;
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  const usage = normalizeLiveUsage(input.usage);
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(sessionId) || !usage) return json({ error: "Falta una sesión o un uso válido." }, 400);
  // Personal balances and final usage are recorded from the provider sideband only.
  if (await isAllocatedSession(db as unknown as AllocationDb, personalIdOf(user), sessionId)) return json({ saved: false, serverManaged: true }, 202);
  const final = input.final === true;
  const incomplete = input.incomplete === true;
  const reason = typeof input.reason === "string" && /^[a-z_]{1,40}$/.test(input.reason) ? input.reason : "";
  const status = final ? "final" : incomplete ? "unconfirmed" : "running";
  const sessionModel = (await db.prepare("SELECT model FROM live_session_usage WHERE session_id = ? AND owner_id = ?").bind(sessionId, personalIdOf(user)).first<{ model: string }>().catch(() => null))?.model;
  const estimatedCostMicros = estimateLiveCostMicros(usage.active_seconds, usage.paused_seconds, sessionModel);
  const now = new Date().toISOString();
  try {
    const result = await db.prepare(
      "UPDATE live_session_usage SET billable_seconds = MAX(billable_seconds, ?), active_seconds = MAX(active_seconds, ?), standby_seconds = MAX(standby_seconds, ?), estimated_cost_micros = MAX(estimated_cost_micros, ?), status = ?, close_reason = CASE WHEN ? != '' THEN ? ELSE close_reason END, finalized_at = CASE WHEN ? = 'final' THEN ? ELSE finalized_at END, updated_at = ? WHERE session_id = ? AND owner_id = ? AND status != 'final'",
    ).bind(usage.seconds, usage.active_seconds, usage.paused_seconds, estimatedCostMicros, status, reason, reason, status, now, now, sessionId, personalIdOf(user)).run();
    if (!result.meta?.changes) {
      const existing=await db.prepare("SELECT status FROM live_session_usage WHERE session_id=? AND owner_id=? AND status='final'").bind(sessionId,personalIdOf(user)).first<{status:string}>();
      if(existing)return json({saved:true,status:"final",alreadyFinal:true});
      return json({ error: "No encontramos una sesión pendiente de tu cuenta." }, 404);
    }
    if (final) await trackAi(personalIdOf(user), { calls: 0, audioSeconds: usage.seconds });
    return json({ saved: true, status, amountUsd: estimatedCostMicros / 1_000_000 });
  } catch {
    return json({ error: "No se pudo registrar el uso de GPT-Live." }, 500);
  }
}
