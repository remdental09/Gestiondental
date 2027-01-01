/** Texto provisional de eventos Realtime, ordenado por el primer evento de cada turno. */
export function createPreviewTranscript() {
  const turns = new Map<string, string>();
  return (event: { type?: string; item_id?: string; delta?: string; transcript?: string }): string => {
    if (event.item_id) {
      if (event.type === "input_audio_buffer.committed" && !turns.has(event.item_id)) turns.set(event.item_id, "");
      if (event.type === "conversation.item.input_audio_transcription.delta" && typeof event.delta === "string")
        turns.set(event.item_id, (turns.get(event.item_id) ?? "") + event.delta);
      if (event.type === "conversation.item.input_audio_transcription.completed" && typeof event.transcript === "string")
        turns.set(event.item_id, event.transcript);
    }
    return [...turns.values()].map(t => t.trim()).filter(Boolean).join(" ");
  };
}

export type PreviewTurn = { voiceSince: number; lastVoice: number };
const VOICE_RMS = 0.012;
/** Tope de un turno sin pausa. Más allá de ~35 s el servicio puede dejar de escribir sin avisar. */
const MAX_TURN_MS = 25_000;
/** Mientras no ha llegado texto se cierra antes, para que las primeras palabras aparezcan pronto. */
const FIRST_TURN_MS = 6_000;
/** Sin medición de volumen (iPhone puede dejar el audio web suspendido) se cierra por reloj. */
const BLIND_TURN_MS = 10_000;
const OPEN_TIMEOUT_MS = 12_000;
const NO_TEXT_TIMEOUT_MS = 10_000;

/**
 * Decide cuándo cerrar un turno. El texto aparece igual mientras se habla: cerrar solo lo fija, así que
 * conviene esperar el fin de la frase. Un corte a mitad de palabra la deja mal escrita y sin contexto.
 */
export function nextPreviewTurn(turn: PreviewTurn, rms: number, now: number, maxMs = MAX_TURN_MS): { turn: PreviewTurn; commit: boolean } {
  const next = rms > VOICE_RMS ? { voiceSince: turn.voiceSince || now, lastVoice: now } : turn;
  if (!next.voiceSince || now - next.voiceSince < 500) return { turn: next, commit: false };
  const spoken = now - next.voiceSince, silence = now - next.lastVoice;
  // Frase larga: basta una pausa breve; solo al llegar al tope se corta sin pausa.
  const commit = silence >= 1200 || (spoken >= maxMs / 2 && silence >= 350) || spoken >= maxMs;
  return commit ? { turn: { voiceSince: 0, lastVoice: 0 }, commit } : { turn: next, commit };
}

export type PreviewStatus = "connecting" | "live" | "unavailable";
class PreviewFailure extends Error {}
const safeCode = (value: unknown) => typeof value === "string" && /^[a-z0-9_]{1,60}$/i.test(value) ? value : "desconocido";

/**
 * Usa la misma pista que MediaRecorder. Si falla, la grabación sigue intacta. Si la sesión con glosario no
 * conecta o no escribe, se intenta una vez más con la configuración básica; si tampoco, informa el motivo.
 */
export function startRealtimePreview(stream: MediaStream, onText: (text: string) => void,
  onStatus?: (status: PreviewStatus, reason?: string) => void): () => void {
  if (typeof RTCPeerConnection === "undefined" || typeof AudioContext === "undefined") { onStatus?.("unavailable", "navegador"); return () => {}; }
  onStatus?.("connecting");
  let stopped = false;
  let kept = "";
  let wrote = false;
  let failed = false;
  let phase = "sesion";
  const startedAt = Date.now();
  let stopAttempt = () => {};
  const attempt = (basic: boolean) => {
    let latest = "";
    stopAttempt = runPreview(stream, basic, text => { latest = text; wrote = true; onText([kept, text].filter(Boolean).join(" ")); },
      next => { phase = next; if (next === "abierta") onStatus?.("live"); },
      reason => {
        if (stopped) return;
        if (basic) { failed = true; onStatus?.("unavailable", reason); return; }
        // Lo ya escrito se conserva mientras se vuelve a conectar.
        kept = latest;
        onStatus?.("connecting");
        attempt(true);
      });
  };
  attempt(false);
  return () => {
    if (stopped) return;
    stopped = true;
    stopAttempt();
    // Un dictado que termina antes de cualquier texto también deja dicho en qué paso quedó.
    if (!wrote && !failed && Date.now() - startedAt >= 4_000) onStatus?.("unavailable", `sin_texto_${phase}`);
  };
}

function runPreview(stream: MediaStream, basic: boolean, onText: (text: string) => void, onPhase: (phase: "sesion" | "llamada" | "conectando" | "abierta") => void, onFail: (reason: string) => void): () => void {
  const abort = new AbortController();
  let peer: RTCPeerConnection | undefined;
  let context: AudioContext | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    abort.abort();
    if (timer) clearInterval(timer);
    if (openTimer) clearTimeout(openTimer);
    peer?.close();
    if (context && context.state !== "closed") void context.close().catch(() => {});
  };
  const fail = (reason: string) => { if (closed) return; close(); onFail(reason); };
  void (async () => {
    try {
      peer = new RTCPeerConnection();
      peer.onconnectionstatechange = () => {
        if (peer?.connectionState === "failed" || peer?.connectionState === "closed") fail("conexion");
      };
      for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
      const channel = peer.createDataChannel("oai-events");
      channel.onopen = () => { if (closed) return; if (openTimer) clearTimeout(openTimer); onPhase("abierta"); };
      channel.onclose = () => fail("canal");
      openTimer = setTimeout(() => fail("sin_conexion"), OPEN_TIMEOUT_MS);
      const transcript = createPreviewTranscript();
      let gotText = false;
      channel.onmessage = ({ data }) => {
        if (closed || typeof data !== "string") return;
        try {
          const event = JSON.parse(data) as Parameters<typeof transcript>[0] & { error?: { code?: string; type?: string } };
          // Un turno fallido o un cierre sin audio no termina la vista: el resto del dictado sigue apareciendo.
          if (event.type === "conversation.item.input_audio_transcription.failed") return;
          if (event.type === "error") {
            if (event.error?.code !== "input_audio_buffer_commit_empty") fail(`evento_${safeCode(event.error?.code ?? event.error?.type)}`);
            return;
          }
          const text = transcript(event);
          if (text) { gotText = true; onText(text); }
        } catch { /* Evento ajeno a la transcripción. */ }
      };
      // Detecta pausas en la misma pista para confirmar turnos sin abrir otro micrófono. No se espera a
      // resume(): en iPhone puede quedar pendiente para siempre y la vista nunca llegaba a conectarse.
      const meter = new AudioContext();
      context = meter;
      const analyser = meter.createAnalyser();
      analyser.fftSize = 1024;
      meter.createMediaStreamSource(stream).connect(analyser);
      if (meter.state !== "running") void meter.resume().catch(() => {});
      const samples = new Float32Array(analyser.fftSize);
      let turn: PreviewTurn = { voiceSince: 0, lastVoice: 0 };
      let firstVoice = 0;
      timer = setInterval(() => {
        if (closed || channel.readyState !== "open") return;
        const measuring = meter.state === "running";
        let sum = 0;
        if (measuring) {
          analyser.getFloatTimeDomainData(samples);
          for (const v of samples) sum += v * v;
        }
        const now = Date.now();
        const step = nextPreviewTurn(turn, measuring ? Math.sqrt(sum / samples.length) : 1, now, !gotText ? FIRST_TURN_MS : measuring ? MAX_TURN_MS : BLIND_TURN_MS);
        turn = step.turn;
        if (step.commit) channel.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
        // Conectado y con voz, pero sin una sola palabra. Sin medición no se sabe si alguien habló.
        if (measuring && turn.voiceSince && !firstVoice) firstVoice = now;
        if (!gotText && firstVoice && now - firstVoice >= NO_TEXT_TIMEOUT_MS) fail("sin_texto");
      }, 100);
      const signal = () => AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]);
      onPhase("sesion");
      const token = await fetch(`/api/dictation/live-session${basic ? "?basico=1" : ""}`, { method: "POST", signal: signal() });
      if (!token.ok) throw new PreviewFailure(`sesion_${token.status}`);
      const data = await token.json() as { value?: string };
      if (!data.value) throw new PreviewFailure("sesion_vacia");
      if (closed) return;
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (closed) return;
      onPhase("llamada");
      const answer = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST", headers: { Authorization: `Bearer ${data.value}`, "Content-Type": "application/sdp" },
        body: offer.sdp, signal: signal(),
      });
      if (!answer.ok) throw new PreviewFailure(`llamada_${answer.status}`);
      const sdp = await answer.text();
      if (closed) return;
      onPhase("conectando");
      await peer.setRemoteDescription({ type: "answer", sdp });
    } catch (cause) { fail(cause instanceof PreviewFailure ? cause.message : "red"); }
  })();
  return close;
}
