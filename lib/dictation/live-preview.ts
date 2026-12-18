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

/** Usa la misma pista que MediaRecorder. Si falla, la grabación sigue intacta. */
export function startRealtimePreview(stream: MediaStream, onText: (text: string) => void,
  onStatus?: (status: "connecting" | "live" | "unavailable") => void): () => void {
  if (typeof RTCPeerConnection === "undefined" || typeof AudioContext === "undefined") { onStatus?.("unavailable"); return () => {}; }
  onStatus?.("connecting");
  const abort = new AbortController();
  let peer: RTCPeerConnection | undefined;
  let context: AudioContext | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    abort.abort();
    if (timer) clearInterval(timer);
    peer?.close();
    if (context && context.state !== "closed") void context.close().catch(() => {});
  };
  void (async () => {
    try {
      peer = new RTCPeerConnection();
      peer.onconnectionstatechange = () => {
        if (!closed && (peer?.connectionState === "failed" || peer?.connectionState === "closed")) { onStatus?.("unavailable"); close(); }
      };
      for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
      const channel = peer.createDataChannel("oai-events");
      channel.onopen = () => { if (!closed) onStatus?.("live"); };
      channel.onclose = () => { if (!closed) { onStatus?.("unavailable"); close(); } };
      const transcript = createPreviewTranscript();
      channel.onmessage = ({ data }) => {
        if (closed || typeof data !== "string") return;
        try {
          const event = JSON.parse(data) as Parameters<typeof transcript>[0];
          if (event.type === "error" || event.type === "conversation.item.input_audio_transcription.failed") { onStatus?.("unavailable"); close(); return; }
          const text = transcript(event);
          if (text) onText(text);
        } catch { /* Evento ajeno a la transcripción. */ }
      };
      // Detecta pausas en la misma pista para confirmar turnos sin abrir otro micrófono.
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      if (context.state === "suspended") await context.resume();
      if (closed) return;
      const samples = new Float32Array(analyser.fftSize);
      let voiceSince = 0, lastVoice = 0;
      timer = setInterval(() => {
        if (closed || channel.readyState !== "open") return;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        const now = Date.now();
        if (Math.sqrt(sum / samples.length) > 0.012) {
          if (!voiceSince) voiceSince = now;
          lastVoice = now;
        }
        if (voiceSince && now - voiceSince >= 500 && (now - lastVoice >= 700 || now - voiceSince >= 7000)) {
          channel.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
          voiceSince = 0;
          lastVoice = 0;
        }
      }, 100);
      const token = await fetch("/api/dictation/live-session", { method: "POST", signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]) });
      if (!token.ok) throw new Error("preview unavailable");
      const data = await token.json() as { value?: string };
      if (!data.value || closed) throw new Error("preview unavailable");
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (closed) return;
      const answer = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST", headers: { Authorization: `Bearer ${data.value}`, "Content-Type": "application/sdp" },
        body: offer.sdp, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
      });
      if (!answer.ok) throw new Error("preview unavailable");
      const sdp = await answer.text();
      if (!closed) await peer.setRemoteDescription({ type: "answer", sdp });
    } catch { if (!closed) onStatus?.("unavailable"); close(); }
  })();
  return close;
}
