/** Vista provisional por la misma pista que se graba. El archivo completo sigue siendo la fuente final. */
export type LivePreviewStatus = "connecting" | "live" | "unavailable";

export function createLiveTranscript() {
  const items = new Map<string, { text: string; complete: boolean }>();
  return {
    accept(event: { type?: unknown; item_id?: unknown; delta?: unknown; transcript?: unknown }): string | null {
      if (typeof event.item_id !== "string" || !event.item_id) return null;
      const previous = items.get(event.item_id) ?? { text: "", complete: false };
      if (event.type === "conversation.item.input_audio_transcription.delta" && typeof event.delta === "string" && !previous.complete) {
        items.set(event.item_id, { text: previous.text + event.delta, complete: false });
      } else if (event.type === "conversation.item.input_audio_transcription.completed" && typeof event.transcript === "string") {
        items.set(event.item_id, { text: event.transcript, complete: true });
      } else return null;
      return [...items.values()].map(item => item.text.trim()).filter(Boolean).join(" ");
    },
  };
}

/** No detiene ni solicita micrófonos. La pista pertenece al grabador que llama esta función. */
export function openLiveTranscriptionPreview(
  stream: MediaStream,
  onText: (text: string) => void,
  onStatus: (status: LivePreviewStatus) => void,
): () => void {
  if (typeof RTCPeerConnection === "undefined") {
    onStatus("unavailable");
    return () => {};
  }
  let closed = false;
  let sessionId = "";
  let peer: RTCPeerConnection | undefined;
  let channel: RTCDataChannel | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let disconnected: ReturnType<typeof setTimeout> | undefined;
  const transcript = createLiveTranscript();
  const endRemote = () => {
    if (!sessionId) return;
    const id = sessionId;
    sessionId = "";
    // El servidor también vence las sesiones abandonadas.
    void fetch("/api/dictation/live-preview", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", sessionId: id }), keepalive: true,
    }).catch(() => {});
  };
  const close = () => {
    if (closed) return;
    closed = true;
    if (deadline) clearTimeout(deadline);
    if (disconnected) clearTimeout(disconnected);
    if (channel) { channel.onmessage = null; channel.onopen = null; channel.onerror = null; channel.close(); }
    if (peer) { peer.onconnectionstatechange = null; peer.close(); }
    endRemote();
  };
  const fail = () => {
    if (closed) return;
    close();
    onStatus("unavailable");
  };
  onStatus("connecting");
  deadline = setTimeout(fail, 12_000);
  void (async () => {
    try {
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== "live") throw new Error("No audio track");
      peer = new RTCPeerConnection();
      peer.addTrack(track, stream);
      channel = peer.createDataChannel("oai-events");
      channel.onopen = () => {
        if (closed) return;
        if (deadline) clearTimeout(deadline);
        onStatus("live");
      };
      channel.onerror = fail;
      channel.onmessage = (message) => {
        if (closed || typeof message.data !== "string") return;
        try {
          const event = JSON.parse(message.data) as { type?: unknown; item_id?: unknown; delta?: unknown; transcript?: unknown };
          if (event.type === "error" || event.type === "conversation.item.input_audio_transcription.failed") { fail(); return; }
          const text = transcript.accept(event);
          if (text) onText(text);
        } catch { /* Ignorar eventos ajenos a la transcripción. */ }
      };
      peer.onconnectionstatechange = () => {
        if (!peer || closed) return;
        if (peer.connectionState === "failed" || peer.connectionState === "closed") { fail(); return; }
        if (peer.connectionState === "disconnected" && !disconnected) {
          disconnected = setTimeout(() => { if (peer?.connectionState === "disconnected") fail(); }, 3_000);
        } else if (peer.connectionState === "connected" && disconnected) {
          clearTimeout(disconnected); disconnected = undefined;
        }
      };
      const offer = await peer.createOffer();
      if (closed) return;
      await peer.setLocalDescription(offer);
      if (closed || !offer.sdp) return;
      const response = await fetch("/api/dictation/live-preview", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open", sdp: offer.sdp }), signal: AbortSignal.timeout(10_000),
      });
      const data = await response.json() as { sdp?: unknown; sessionId?: unknown };
      if (typeof data.sessionId === "string") sessionId = data.sessionId;
      if (closed) { endRemote(); return; }
      if (!response.ok || !sessionId || typeof data.sdp !== "string" || !data.sdp.startsWith("v=")) throw new Error("Invalid response");
      await peer.setRemoteDescription({ type: "answer", sdp: data.sdp });
    } catch { fail(); }
  })();
  return close;
}
