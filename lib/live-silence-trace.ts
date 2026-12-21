// Diagnóstico del corte por silencio (15-dic-2026, Luis: «sigue cortando a los 15 segundos mientras cancela una hora o hace
// un procedimiento, y yo me quedo callado esperando que me avise cuando terminó»). Guarda solo los últimos eventos técnicos
// de la conversación (tipo de evento, nombre de la función, código de error y cuándo), nunca lo que se dijo ni datos de
// pacientes. Si el reloj de silencio corta, el resumen queda en «Fallos recientes de Niza» (Configuración) para copiarlo.

export type TraceEntry = { at: number; label: string };

const MAX_ENTRIES = 30;

/** Etiqueta corta y sin contenido para un mensaje del canal de GPT-Live; null si no aporta al diagnóstico. */
export function traceLabel(message: Record<string, unknown>): string | null {
  const type = typeof message.type === "string" ? message.type : "";
  if (!type) return null;
  if (type === "response.event") {
    const inner = message.event && typeof message.event === "object" ? message.event as Record<string, unknown> : {};
    const innerType = typeof inner.type === "string" ? inner.type : "";
    const item = inner.item && typeof inner.item === "object" ? inner.item as Record<string, unknown> : null;
    if (innerType === "response.output_item.done" && item?.type === "function_call") return "pide " + safeToken(item.name);
    if (/^response\.(created|completed|done|failed|incomplete|cancell?ed)$/.test(innerType)) return innerType.replace("response.", "resp.");
    return null;
  }
  if (type === "error") {
    const error = message.error && typeof message.error === "object" ? message.error as Record<string, unknown> : {};
    return "error " + (safeToken(error.code) || safeToken(error.type) || "?");
  }
  if (type === "session.delegation.created") return "delega";
  if (type === "input_audio_buffer.speech_started") return "habla prof";
  if (type === "session.input_transcript.done") return "frase prof";
  if (type === "session.output_transcript.done") return "frase Niza";
  if (/^session\.(started|paused|resumed|closed)$/.test(type)) return type.replace("session.", "ses.");
  return null;
}

function safeToken(value: unknown): string {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,48}$/.test(value) ? value : "";
}

export class SilenceTrace {
  private entries: TraceEntry[] = [];
  push(label: string | null, at = Date.now()) {
    if (!label) return;
    const last = this.entries[this.entries.length - 1];
    if (last && last.label === label && at - last.at < 1000) { last.at = at; return; }
    this.entries.push({ at, label });
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
  }
  reset() { this.entries = []; }
  recent(): readonly TraceEntry[] { return this.entries; }
}

const ago = (now: number, at: number | null | undefined) => at == null || !Number.isFinite(at) ? "nunca" : Math.max(0, Math.round((now - at) / 1000)) + "s";

/** Resumen de ≤200 caracteres: cuánto hacía de cada cosa y los últimos eventos (con segundos antes del corte). */
export function silenceSummary(input: { now: number; reason: string; userVoiceAt: number | null; nizaVoiceAt: number | null; lastWorkAt: number | null; pendingCalls: number; responseBusy: boolean; asked?: boolean; task?: boolean; entries: readonly TraceEntry[] }): string {
  const { now } = input;
  const head = `${input.reason}; prof ${ago(now, input.userVoiceAt)}, Niza ${ago(now, input.nizaVoiceAt)}, trabajo ${ago(now, input.lastWorkAt)}, fn ${input.pendingCalls}, resp ${input.responseBusy ? 1 : 0}${input.asked === undefined ? "" : `, preg ${input.asked ? 1 : 0}`}${input.task === undefined ? "" : `, tarea ${input.task ? 1 : 0}`}.`;
  const tail: string[] = [];
  let length = head.length;
  for (let i = input.entries.length - 1; i >= 0; i--) {
    const entry = input.entries[i];
    const part = `${entry.label} -${Math.max(0, Math.round((now - entry.at) / 1000))}`;
    if (length + part.length + 2 > 198) break;
    tail.unshift(part);
    length += part.length + 2;
  }
  return (head + " " + tail.join(", ")).trim();
}
