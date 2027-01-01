// Prueba de conexión real de un modelo de voz con la API key del Worker (la clave nunca sale del servidor).
// Abre UNA sesión WebSocket silenciosa, espera session.started, la cierra y espera session.closed.
// Sin audio, sin herramientas, sin datos de pacientes. Costo: ~1–3 segundos de sesión activa.
import type { LiveVoiceModelId } from "./live-models.ts";
import { liveProviderErrorCode } from "./live-response-gate.ts";

type ProbeSocket = { accept(): void; send(text: string): void; close(code?: number, reason?: string): void; addEventListener(type: string, listener: (event: { data?: unknown }) => void): void };

export type ProbeResult = {
  model: LiveVoiceModelId;
  ok: boolean;
  /** HTTP del intento de conexión (101 = WebSocket aceptado). */
  status: number | null;
  code: string | null;
  /** ms hasta session.started. */
  startedMs: number | null;
  /** Cierre confirmado por OpenAI y segundos que reportó. */
  closed: boolean;
  billedSeconds: number | null;
};

export async function probeLiveModel(model: LiveVoiceModelId, key: string, fetcher: typeof fetch = fetch, timeoutMs = 12_000, clock = () => Date.now()): Promise<ProbeResult> {
  const result: ProbeResult = { model, ok: false, status: null, code: null, startedMs: null, closed: false, billedSeconds: null };
  const began = clock();
  let response: Response;
  try {
    response = await fetcher("https://api.openai.com/v1/live/sessions", { headers: { Authorization: "Bearer " + key, Upgrade: "websocket" }, signal: AbortSignal.timeout(timeoutMs) });
  } catch { result.code = "network"; return result; }
  result.status = response.status;
  const socket = (response as unknown as { webSocket?: ProbeSocket }).webSocket;
  if (response.status !== 101 || !socket) {
    try { const body = await response.json() as { error?: { code?: unknown } }; result.code = liveProviderErrorCode(body?.error?.code) || null; } catch { /* sin cuerpo */ }
    return result;
  }
  return new Promise(resolve => {
    let done = false;
    let sessionId = "";
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { socket.close(1000, "probe"); } catch { /* ya cerrado */ }
      resolve(result);
    };
    const timer = setTimeout(() => { if (!result.code) result.code = result.ok ? "close_timeout" : "start_timeout"; finish(); }, timeoutMs);
    socket.addEventListener("message", event => {
      let e: { type?: string; session?: { id?: string }; error?: { code?: unknown }; usage?: { seconds?: unknown } };
      try { e = JSON.parse(String(event.data)); } catch { return; }
      if (e.type === "session.started" && !result.ok) {
        result.ok = true;
        result.startedMs = clock() - began;
        sessionId = typeof e.session?.id === "string" ? e.session.id : "";
        try { socket.send(JSON.stringify({ type: "session.close", event_id: "speakdent_probe_close" })); } catch { finish(); }
      } else if (e.type === "error" && !result.ok) {
        result.code = liveProviderErrorCode(e.error?.code) || "error";
        finish();
      } else if (e.type === "session.closed" && (!sessionId || e.session?.id === sessionId)) {
        result.closed = true;
        const seconds = Number(e.usage?.seconds);
        result.billedSeconds = Number.isFinite(seconds) ? seconds : null;
        finish();
      }
    });
    socket.addEventListener("close", () => finish());
    socket.addEventListener("error", () => { if (!result.code) result.code = "socket"; finish(); });
    try {
      socket.accept();
      socket.send(JSON.stringify({ type: "session.start", event_id: "speakdent_probe_start", session: {
        model, store: false,
        instructions: "Prueba técnica silenciosa de SpeakDent. No hables ni hagas nada.",
        audio: { format: { type: "audio/pcm", rate: 24000 } },
        delegation: { type: "client" },
      } }));
    } catch { result.code = "socket"; finish(); }
  });
}
