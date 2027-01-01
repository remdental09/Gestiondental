// Modelos de voz de Niza: fuente única. Ningún otro archivo debe escribir «gpt-live-1.x» a mano.
// Documentación oficial consultada el 19-dic-2026 (developers.openai.com): gpt-live-1.2 salió el 18-dic-2026
// en v1/live/sessions, con video opcional en la oferta WebRTC, `speech_eagerness` (low/medium/high) y voces nuevas.
// Precio oficial de 1.2: US$0,05/min audio activo, US$0,07/min con video (solo mientras se comparte), US$0,02/min en espera.
// 1.1: US$0,05/min activo, US$0,02/min en espera. Se cobra por segundo.
//
// Despliegue gradual sin publicar de nuevo: la configuración vive en D1 (app/niza-voice-config-db.ts) y la edita el
// desarrollador en /desarrollador. Las variables del Worker solo dan los valores por defecto.

export const LIVE_VOICE_MODELS = ["gpt-live-1.1", "gpt-live-1.2"] as const;
export type LiveVoiceModelId = (typeof LIVE_VOICE_MODELS)[number];

export type LiveModelSpec = {
  label: string;
  activeUsdPerMinute: number;
  standbyUsdPerMinute: number;
  /** Tarifa total por minuto mientras se comparte video; null = el modelo no acepta video. */
  activeVideoUsdPerMinute: number | null;
  speechEagerness: boolean;
};

export const LIVE_MODEL_SPECS: Record<LiveVoiceModelId, LiveModelSpec> = {
  "gpt-live-1.1": { label: "GPT-Live 1.1", activeUsdPerMinute: 0.05, standbyUsdPerMinute: 0.02, activeVideoUsdPerMinute: null, speechEagerness: false },
  "gpt-live-1.2": { label: "GPT-Live 1.2", activeUsdPerMinute: 0.05, standbyUsdPerMinute: 0.02, activeVideoUsdPerMinute: 0.07, speechEagerness: true },
};

export const LIVE_VOICE_12 = "gpt-live-1.2" as const;
export const DEFAULT_PRIMARY_MODEL: LiveVoiceModelId = LIVE_VOICE_12;
export const DEFAULT_FALLBACK_MODEL: LiveVoiceModelId = "gpt-live-1.1";

export const isLiveVoiceModel = (value: unknown): value is LiveVoiceModelId =>
  typeof value === "string" && (LIVE_VOICE_MODELS as readonly string[]).includes(value);

export type LiveRollout = "off" | "pilot" | "percent" | "all";
const ROLLOUTS: readonly LiveRollout[] = ["off", "pilot", "percent", "all"];
export type SpeechEagerness = "low" | "medium" | "high";
const EAGERNESS: readonly SpeechEagerness[] = ["low", "medium", "high"];

export type LiveModelConfig = {
  primary: LiveVoiceModelId;
  fallback: LiveVoiceModelId;
  /** Interruptor general de 1.2 (o del principal): apagado = todos con el respaldo, al instante. */
  primaryEnabled: boolean;
  rollout: LiveRollout;
  /** 0–100, solo con rollout «percent». La misma cuenta cae siempre en el mismo grupo. */
  percent: number;
  /** Correos o IDs personales que prueban el principal con rollout «pilot» o «percent». */
  pilots: string[];
  autoFallback: boolean;
  /** Solo se envía a modelos que lo admiten; null = valor por defecto de OpenAI (medium). */
  speechEagerness: SpeechEagerness | null;
  /** Minutos sin volver a intentar el principal tras un rechazo explícito. */
  cooldownMinutes: number;
  /** La configuración global nunca concede captura. El rescate requiere un gesto y permiso local por llamada. */
  visualEnabled: false;
};

export const DEFAULT_LIVE_MODEL_CONFIG: LiveModelConfig = {
  primary: DEFAULT_PRIMARY_MODEL,
  fallback: DEFAULT_FALLBACK_MODEL,
  primaryEnabled: true,
  // Solo el desarrollador y los pilotos hasta que se vea funcionar con voz real.
  rollout: "pilot",
  percent: 0,
  pilots: [],
  autoFallback: true,
  speechEagerness: null,
  cooldownMinutes: 30,
  visualEnabled: false,
};

type ConfigEnv = {
  NIZA_VOICE_PRIMARY?: string; NIZA_VOICE_FALLBACK?: string; NIZA_VOICE_ROLLOUT?: string;
  NIZA_VOICE_PERCENT?: string; NIZA_VOICE_PILOTS?: string; NIZA_VOICE_AUTO_FALLBACK?: string;
  NIZA_VOICE_PRIMARY_ENABLED?: string;
};

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const pilotList = (value: unknown): string[] => {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,;]+/) : [];
  return [...new Set(raw.map(v => String(v).trim().toLowerCase()).filter(v => v && v.length <= 200))].slice(0, 200);
};
const flag = (value: unknown, fallback: boolean) => {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return fallback;
  const v = value.trim().toLowerCase();
  return v === "1" || v === "true" || v === "on" ? true : v === "0" || v === "false" || v === "off" ? false : fallback;
};

/** Valida y completa una configuración (de D1, del panel o del entorno). Lo desconocido vuelve al valor seguro. */
export function normalizeLiveModelConfig(input: unknown, base: LiveModelConfig = DEFAULT_LIVE_MODEL_CONFIG): LiveModelConfig {
  const v = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const primary = isLiveVoiceModel(v.primary) ? v.primary : base.primary;
  let fallback = isLiveVoiceModel(v.fallback) ? v.fallback : base.fallback;
  if (fallback === primary) fallback = primary === "gpt-live-1.1" ? "gpt-live-1.2" : "gpt-live-1.1";
  const rollout = ROLLOUTS.includes(v.rollout as LiveRollout) ? v.rollout as LiveRollout : base.rollout;
  const eager = v.speechEagerness === null ? null : EAGERNESS.includes(v.speechEagerness as SpeechEagerness) ? v.speechEagerness as SpeechEagerness : base.speechEagerness;
  return {
    primary, fallback,
    primaryEnabled: flag(v.primaryEnabled, base.primaryEnabled),
    rollout,
    percent: clampInt(v.percent, 0, 100, base.percent),
    pilots: "pilots" in v ? pilotList(v.pilots) : base.pilots,
    autoFallback: flag(v.autoFallback, base.autoFallback),
    speechEagerness: eager,
    cooldownMinutes: clampInt(v.cooldownMinutes, 1, 24 * 60, base.cooldownMinutes),
    visualEnabled: false,
  };
}

/** Valores por defecto desde las variables del Worker (opcionales). */
export function liveModelConfigFromEnv(env: ConfigEnv = {}): LiveModelConfig {
  return normalizeLiveModelConfig({
    primary: env.NIZA_VOICE_PRIMARY?.trim(),
    fallback: env.NIZA_VOICE_FALLBACK?.trim(),
    rollout: env.NIZA_VOICE_ROLLOUT?.trim(),
    percent: env.NIZA_VOICE_PERCENT,
    ...(env.NIZA_VOICE_PILOTS ? { pilots: env.NIZA_VOICE_PILOTS } : {}),
    autoFallback: env.NIZA_VOICE_AUTO_FALLBACK,
    primaryEnabled: env.NIZA_VOICE_PRIMARY_ENABLED,
  });
}

/** Grupo estable 0–99 para el porcentaje (FNV-1a del ID personal; no se guarda nada). */
export function rolloutBucket(ownerId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < ownerId.length; i++) { hash ^= ownerId.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash % 100;
}

export type LiveModelChoice = {
  model: LiveVoiceModelId;
  /** Modelo al que se puede pasar si el elegido se rechaza antes de crear la sesión; null = sin respaldo. */
  fallback: LiveVoiceModelId | null;
  reason: "disabled" | "not_in_rollout" | "pilot" | "percent" | "all" | "cooldown";
};

/** Qué modelo abre esta cuenta ahora. `blockedUntilMs` = enfriamiento global del principal tras un rechazo. */
export function chooseLiveModel(
  config: LiveModelConfig,
  who: { ownerId: string; email?: string | null; developer?: boolean },
  blockedUntilMs = 0,
  now = Date.now(),
): LiveModelChoice {
  const backup = config.autoFallback ? config.fallback : null;
  if (!config.primaryEnabled || config.rollout === "off") return { model: config.fallback, fallback: null, reason: "disabled" };
  const ids = [who.ownerId, who.email ?? ""].map(v => v.trim().toLowerCase()).filter(Boolean);
  const pilot = Boolean(who.developer) || ids.some(id => config.pilots.includes(id));
  const included = config.rollout === "all" ? "all"
    : pilot ? "pilot"
      : config.rollout === "percent" && rolloutBucket(who.ownerId) < config.percent ? "percent"
        : null;
  if (!included) return { model: config.fallback, fallback: null, reason: "not_in_rollout" };
  if (blockedUntilMs > now && config.autoFallback) return { model: config.fallback, fallback: null, reason: "cooldown" };
  return { model: config.primary, fallback: backup, reason: included };
}

export type LiveRejection = { status: number; code: string; param: string };

/**
 * ¿Conviene abrir el modelo de respaldo? Solo ante una respuesta HTTP explícita de OpenAI (sin sesión creada,
 * así nunca hay dos sesiones facturables). Un corte de red o un timeout NO cambia de modelo: podría existir
 * una sesión remota. Un rechazo del modelo de delegación (Responses) lo maneja lib/live-intelligence.ts.
 */
export function isVoiceModelRejection({ status, code, param }: LiveRejection): boolean {
  const field = param.replace(/^session\./, "");
  if (field.startsWith("delegation")) return false;
  if (field === "speech_eagerness" || field === "model" || field === "audio.output.voice") return [400, 403, 404, 422].includes(status);
  if (code === "model_not_found") return [400, 403, 404].includes(status);
  // Acceso o servicio del modelo: 403 sin campo, límite propio del modelo (1.1 y 1.2 tienen cupos separados) y fallas 5xx.
  if (status === 403 && !field) return true;
  if (status === 429) return true;
  return status >= 500 && status <= 599;
}

/** Costo estimado en microdólares según el modelo efectivo (el recargo requiere duración de video conocida). */
export function estimateModelCostMicros(model: unknown, activeSeconds: number, standbySeconds: number, videoSeconds = 0): number {
  const spec = LIVE_MODEL_SPECS[isLiveVoiceModel(model) ? model : DEFAULT_FALLBACK_MODEL];
  const active = Math.max(0, Math.floor(activeSeconds));
  const standby = Math.max(0, Math.floor(standbySeconds));
  const video = spec.activeVideoUsdPerMinute === null ? 0 : Math.min(active, Math.max(0, Math.floor(videoSeconds)));
  const usd = (active - video) * spec.activeUsdPerMinute / 60
    + video * (spec.activeVideoUsdPerMinute ?? spec.activeUsdPerMinute) / 60
    + standby * spec.standbyUsdPerMinute / 60;
  return Math.round(usd * 1_000_000);
}

/** Campos de sesión propios del modelo (p. ej. speech_eagerness solo en 1.2). */
export function modelSessionFields(model: LiveVoiceModelId, config: LiveModelConfig): Record<string, unknown> {
  return LIVE_MODEL_SPECS[model].speechEagerness && config.speechEagerness ? { speech_eagerness: config.speechEagerness } : {};
}
