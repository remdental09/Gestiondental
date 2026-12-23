// Configuración y estado de los modelos de voz de Niza en D1 (migración 0078; también se crean solas si faltan).
// Sin datos de pacientes: solo modelo, resultado técnico, código de error y latencia.
import { isLiveVoiceModel, liveModelConfigFromEnv, LIVE_VOICE_MODELS, normalizeLiveModelConfig, type LiveModelConfig, type LiveVoiceModelId } from "../lib/live-models.ts";
import { readWithSchemaRepair, runD1Setup } from "../lib/d1-setup.ts";

type Statement = {
  bind(...values: unknown[]): Statement;
  run(): Promise<{ meta?: { changes?: number } }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
};
export type VoiceConfigDb = { prepare(sql: string): Statement };

export const VOICE_TABLES_SQL = [
  "CREATE TABLE IF NOT EXISTS niza_voice_settings (id INTEGER PRIMARY KEY CHECK (id = 1), config TEXT NOT NULL, primary_blocked_until INTEGER NOT NULL DEFAULT 0, blocked_reason TEXT, updated_at TEXT NOT NULL, updated_by TEXT)",
  "CREATE TABLE IF NOT EXISTS niza_voice_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, status INTEGER, code TEXT, latency_ms INTEGER, detail TEXT)",
  "CREATE INDEX IF NOT EXISTS niza_voice_events_model_at_idx ON niza_voice_events(model, at_ms)",
];

let ensured: Promise<void> | null = null;
export function ensureVoiceTables(db: VoiceConfigDb): Promise<void> {
  ensured ??= runD1Setup(db, VOICE_TABLES_SQL).catch(error => { ensured = null; throw error; });
  return ensured;
}
/** Solo pruebas. */
export function resetVoiceTablesCache() { ensured = null; }

export type VoiceSettings = { config: LiveModelConfig; blockedUntil: number; blockedReason: string | null; updatedAt: string | null; updatedBy: string | null; source: "d1" | "env" };

type EnvLike = Parameters<typeof liveModelConfigFromEnv>[0];

/** Configuración vigente: la guardada en D1 o, si no hay, la de las variables del Worker. Un fallo de lectura usa el entorno. */
export async function readVoiceSettings(db: VoiceConfigDb, env: EnvLike = {}): Promise<VoiceSettings> {
  const base = liveModelConfigFromEnv(env);
  try {
    const row = await readWithSchemaRepair(
      async () => db.prepare("SELECT config, primary_blocked_until, blocked_reason, updated_at, updated_by FROM niza_voice_settings WHERE id = 1")
      .bind().first<{ config: string; primary_blocked_until: number; blocked_reason: string | null; updated_at: string; updated_by: string | null }>(),
      () => ensureVoiceTables(db),
    );
    if (!row) return { config: base, blockedUntil: 0, blockedReason: null, updatedAt: null, updatedBy: null, source: "env" };
    let parsed: unknown = null;
    try { parsed = JSON.parse(row.config); } catch { /* configuración dañada: valores seguros */ }
    return { config: normalizeLiveModelConfig(parsed, base), blockedUntil: Number(row.primary_blocked_until) || 0, blockedReason: row.blocked_reason, updatedAt: row.updated_at, updatedBy: row.updated_by, source: "d1" };
  } catch {
    return { config: base, blockedUntil: 0, blockedReason: null, updatedAt: null, updatedBy: null, source: "env" };
  }
}

/** Guarda la configuración del panel. Cambiar de modelo o reactivar levanta el enfriamiento. */
export async function saveVoiceSettings(db: VoiceConfigDb, input: unknown, by: string, env: EnvLike = {}, now = new Date()): Promise<LiveModelConfig> {
  await ensureVoiceTables(db);
  const current = await readVoiceSettings(db, env);
  const config = normalizeLiveModelConfig(input, current.config);
  await db.prepare("INSERT INTO niza_voice_settings (id, config, primary_blocked_until, blocked_reason, updated_at, updated_by) VALUES (1, ?, 0, NULL, ?, ?) ON CONFLICT(id) DO UPDATE SET config = excluded.config, primary_blocked_until = 0, blocked_reason = NULL, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(JSON.stringify(config), now.toISOString(), by.slice(0, 200)).run();
  return config;
}

/** Enfriamiento global del principal tras un rechazo explícito: las próximas sesiones abren el respaldo sin insistir. */
export async function blockPrimary(db: VoiceConfigDb, config: LiveModelConfig, reason: string, now = Date.now()): Promise<number> {
  const until = now + config.cooldownMinutes * 60_000;
  try {
    await ensureVoiceTables(db);
    await db.prepare("INSERT INTO niza_voice_settings (id, config, primary_blocked_until, blocked_reason, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, 'auto') ON CONFLICT(id) DO UPDATE SET primary_blocked_until = excluded.primary_blocked_until, blocked_reason = excluded.blocked_reason")
      .bind(JSON.stringify(config), until, reason.slice(0, 120), new Date(now).toISOString()).run();
  } catch { /* sin D1 el enfriamiento no se guarda; la siguiente sesión volverá a intentar una vez */ }
  return until;
}

export type VoiceEvent = { model: string; kind: "start" | "fallback" | "rejected" | "probe"; ok: boolean; status?: number | null; code?: string | null; latencyMs?: number | null; detail?: string | null };
const safeToken = (value: unknown, max = 80) => typeof value === "string" && /^[A-Za-z0-9_.:\- ]{0,200}$/.test(value) ? value.slice(0, max) : null;

/** Registro técnico (para el administrador). Nunca lleva texto de la conversación ni identificadores de pacientes. */
export async function recordVoiceEvent(db: VoiceConfigDb, event: VoiceEvent, now = Date.now()): Promise<void> {
  try {
    await ensureVoiceTables(db);
    await db.prepare("INSERT INTO niza_voice_events (at_ms, model, kind, ok, status, code, latency_ms, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(now, isLiveVoiceModel(event.model) ? event.model : "otro", event.kind, event.ok ? 1 : 0, event.status ?? null, safeToken(event.code), event.latencyMs == null ? null : Math.max(0, Math.round(event.latencyMs)), safeToken(event.detail, 120)).run();
    // Conserva 60 días.
    if (now % 20 === 0) await db.prepare("DELETE FROM niza_voice_events WHERE at_ms < ?").bind(now - 60 * 86_400_000).run();
  } catch { /* el registro no debe impedir una conversación */ }
}

export type ModelHealth = {
  model: LiveVoiceModelId;
  lastOkAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
  medianLatencyMs: number | null;
  starts24h: number;
  errors24h: number;
  fallbacks24h: number;
  month: { sessions: number; seconds: number; activeSeconds: number; standbySeconds: number; amountUsd: number };
};

const median = (values: number[]) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/** Estado por modelo: última conexión, latencia de inicio (mediana de las últimas 20), errores, respaldos y consumo del mes. */
export async function voiceHealth(db: VoiceConfigDb, monthFrom: string, monthTo: string, now = Date.now()): Promise<{ models: ModelHealth[]; recent: Array<{ atMs: number; model: string; kind: string; ok: boolean; status: number | null; code: string | null; latencyMs: number | null; detail: string | null }> }> {
  await ensureVoiceTables(db);
  const since = now - 86_400_000;
  const models: ModelHealth[] = [];
  for (const model of LIVE_VOICE_MODELS) {
    const lastOk = await db.prepare("SELECT MAX(at_ms) AS at FROM niza_voice_events WHERE model = ? AND ok = 1").bind(model).first<{ at: number | null }>();
    const lastErr = await db.prepare("SELECT at_ms, status, code FROM niza_voice_events WHERE model = ? AND ok = 0 ORDER BY at_ms DESC LIMIT 1").bind(model).first<{ at_ms: number; status: number | null; code: string | null }>();
    const latencies = await db.prepare("SELECT latency_ms FROM niza_voice_events WHERE model = ? AND ok = 1 AND latency_ms IS NOT NULL ORDER BY at_ms DESC LIMIT 20").bind(model).all<{ latency_ms: number }>();
    const counts = await db.prepare("SELECT SUM(CASE WHEN kind IN ('start','probe') AND ok = 1 THEN 1 ELSE 0 END) AS starts, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS errors, SUM(CASE WHEN kind = 'fallback' THEN 1 ELSE 0 END) AS fallbacks FROM niza_voice_events WHERE model = ? AND at_ms >= ?").bind(model, since).first<{ starts: number; errors: number; fallbacks: number }>();
    const usage = await db.prepare("SELECT COUNT(*) AS sessions, SUM(billable_seconds) AS seconds, SUM(active_seconds) AS active, SUM(standby_seconds) AS standby, SUM(estimated_cost_micros) AS micros FROM live_session_usage WHERE model = ? AND day >= ? AND day < ?").bind(model, monthFrom, monthTo).first<{ sessions: number; seconds: number; active: number; standby: number; micros: number }>().catch(() => null);
    models.push({
      model,
      lastOkAt: lastOk?.at ?? null,
      lastErrorAt: lastErr?.at_ms ?? null,
      lastError: lastErr ? [lastErr.status ? `HTTP ${lastErr.status}` : "", lastErr.code ?? ""].filter(Boolean).join(" · ") || "error" : null,
      medianLatencyMs: median(latencies.results.map(r => Number(r.latency_ms)).filter(Number.isFinite)),
      starts24h: Number(counts?.starts) || 0,
      errors24h: Number(counts?.errors) || 0,
      fallbacks24h: Number(counts?.fallbacks) || 0,
      month: { sessions: Number(usage?.sessions) || 0, seconds: Number(usage?.seconds) || 0, activeSeconds: Number(usage?.active) || 0, standbySeconds: Number(usage?.standby) || 0, amountUsd: (Number(usage?.micros) || 0) / 1_000_000 },
    });
  }
  const recent = await db.prepare("SELECT at_ms, model, kind, ok, status, code, latency_ms, detail FROM niza_voice_events ORDER BY at_ms DESC LIMIT 15").bind().all<{ at_ms: number; model: string; kind: string; ok: number; status: number | null; code: string | null; latency_ms: number | null; detail: string | null }>();
  return { models, recent: recent.results.map(r => ({ atMs: r.at_ms, model: r.model, kind: r.kind, ok: Boolean(r.ok), status: r.status, code: r.code, latencyMs: r.latency_ms, detail: r.detail })) };
}
