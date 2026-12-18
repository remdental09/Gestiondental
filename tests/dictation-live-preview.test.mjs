import test from "node:test";
import assert from "node:assert/strict";
import { createLiveTranscript, openLiveTranscriptionPreview } from "../lib/dictation/live-transcription-preview.ts";
import { openLivePreview, closeLivePreview, sweepLivePreviews, previewCallId, LIVE_PREVIEW_MS } from "../lib/dictation/live-transcription-server.ts";

function database() {
  const leases = new Map(), usage = [];
  return {
    leases, usage,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...values) { args = values; return stmt; },
        async first() {
          if (sql.startsWith("SELECT owner_id")) return leases.get(args[0]) ?? null;
          if (sql.startsWith("INSERT OR IGNORE")) {
            const [owner_id, token, expires_at] = args;
            if (leases.has(owner_id)) return null;
            leases.set(owner_id, { owner_id, token, expires_at }); return { token };
          }
          if (sql.startsWith("UPDATE")) {
            const [token, owner, previous, now] = args, row = leases.get(owner);
            if (!row || row.token !== previous || row.expires_at <= now) return null;
            row.token = token; return { token };
          }
          if (sql.startsWith("DELETE")) {
            const [owner, token] = args, row = leases.get(owner);
            if (!row || row.token !== token) return null;
            leases.delete(owner); return { token };
          }
          throw new Error("Unexpected query");
        },
        async all() { return { results: [...leases.values()].filter(row => row.owner_id.startsWith("dictation-preview:") && row.expires_at <= args[1]) }; },
        async run() {
          if (sql.startsWith("INSERT INTO ai_usage")) usage.push(args);
          else if (sql.startsWith("DELETE")) {
            const [owner, token] = args;
            if (leases.get(owner)?.token === token) leases.delete(owner);
          }
          return {};
        },
      };
      return stmt;
    },
  };
}

function provider() {
  const requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    if (url.endsWith("/hangup")) return new Response("", { status: 200 });
    return new Response("v=0\r\nanswer", { headers: { Location: "/v1/realtime/calls/rtc_test123456" } });
  };
  return { requests, fetcher };
}

test("la vista acumula deltas y reemplaza cada frase al completarse", () => {
  const transcript = createLiveTranscript();
  const delta = (id, text) => ({ type: "conversation.item.input_audio_transcription.delta", item_id: id, delta: text });
  assert.equal(transcript.accept(delta("a", "Caries ")), "Caries");
  assert.equal(transcript.accept(delta("a", "oclusal")), "Caries oclusal");
  assert.equal(transcript.accept(delta("b", "Pieza")), "Caries oclusal Pieza");
  assert.equal(transcript.accept({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "Caries oclusal." }), "Caries oclusal. Pieza");
  assert.equal(transcript.accept(delta("a", " repetida")), null);
  assert.equal(transcript.accept({ type: "error" }), null);
});

test("la sesión queda ligada al usuario y solo se cobra una vez al cerrar", async () => {
  const db = database(), { requests, fetcher } = provider(), now = Date.now();
  const session = await openLivePreview(db, "usuario", "persona", "v=0\r\nsdp", "test-key", fetcher, now);
  assert.ok(session.sessionId);
  assert.equal(session.sdp, "v=0\r\nanswer");
  const config = JSON.parse(requests[0].init.body.get("session"));
  assert.equal(config.type, "transcription");
  assert.equal(config.audio.input.transcription.model, "gpt-live-transcribe");
  assert.deepEqual(config.audio.input.transcription.languages, ["es"]);
  assert.equal(await openLivePreview(db, "usuario", "persona", "v=0", "test-key", fetcher), null);
  assert.equal(await closeLivePreview(db, "otro", "persona", session.sessionId, "test-key", now + 5000, fetcher), false);
  assert.equal(await closeLivePreview(db, "usuario", "persona", session.sessionId, "test-key", now + 5000, fetcher), true);
  assert.equal(await closeLivePreview(db, "usuario", "persona", session.sessionId, "test-key", now + 5000, fetcher), false);
  assert.equal(db.usage.length, 1);
  assert.equal(db.usage[0][5], 5);
  assert.equal(db.leases.size, 0);
});

test("el cron cierra sesiones abandonadas y limita el tiempo registrado", async () => {
  const db = database(), { fetcher } = provider(), now = Date.now();
  await openLivePreview(db, "usuario", "persona", "v=0", "test-key", fetcher, now);
  assert.deepEqual(await sweepLivePreviews(db, "test-key", now + LIVE_PREVIEW_MS + 60000, fetcher), { closed: 1 });
  assert.equal(db.usage[0][5], LIVE_PREVIEW_MS / 1000);
  assert.deepEqual(await sweepLivePreviews(db, "test-key", now + LIVE_PREVIEW_MS + 60000, fetcher), { closed: 0 });
});

test("un cierre fallido conserva la reserva para reintentar", async () => {
  const db = database(), { fetcher } = provider(), now = Date.now();
  const session = await openLivePreview(db, "usuario", "persona", "v=0", "test-key", fetcher, now);
  const failing = async () => new Response("", { status: 503 });
  assert.equal(await closeLivePreview(db, "usuario", "persona", session.sessionId, "test-key", now + 1000, failing), false);
  assert.equal(db.leases.size, 1);
  assert.equal((await sweepLivePreviews(db, "test-key", now + LIVE_PREVIEW_MS, fetcher)).closed, 1);
});

test("una respuesta de señalización inválida nunca se entrega al navegador", async () => {
  const db = database();
  await assert.rejects(openLivePreview(db, "usuario", "persona", "v=0", "test-key", async () => new Response("v=0")));
  assert.equal(db.leases.size, 0);
  assert.equal(previewCallId("https://example.org/other/rtc_test123456"), null);
  assert.equal(previewCallId("/v1/realtime/calls/rtc_test123456"), "rtc_test123456");
});

test("la vista usa la pista existente y cierra la sesión remota sin detener el grabador", async () => {
  const originalPeer = globalThis.RTCPeerConnection, originalFetch = globalThis.fetch;
  const requests = [], statuses = [], texts = [];
  let peer;
  class Peer {
    constructor() { peer = this; this.connectionState = "new"; }
    addTrack(track, stream) { this.track = track; this.stream = stream; }
    createDataChannel() { return this.channel = { close() { this.closed = true; } }; }
    async createOffer() { return { type: "offer", sdp: "v=0\r\noffer" }; }
    async setLocalDescription() {}
    async setRemoteDescription(answer) { this.answer = answer; }
    close() { this.closed = true; }
  }
  globalThis.RTCPeerConnection = Peer;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body); requests.push(body);
    return body.action === "open" ? Response.json({ sdp: "v=0\r\nanswer", sessionId: "session-123456" }) : Response.json({ closed: true });
  };
  const track = { readyState: "live", stop() { throw new Error("El grabador conserva la pista"); } };
  const stream = { getAudioTracks: () => [track] };
  try {
    const close = openLiveTranscriptionPreview(stream, text => texts.push(text), status => statuses.push(status));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(peer.track, track);
    assert.equal(peer.stream, stream);
    peer.channel.onopen();
    peer.channel.onmessage({ data: JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", item_id: "1", delta: "Caries" }) });
    assert.deepEqual(statuses, ["connecting", "live"]);
    assert.deepEqual(texts, ["Caries"]);
    close(); close();
    assert.equal(peer.closed, true);
    assert.equal(requests.filter(r => r.action === "close").length, 1);
  } finally { globalThis.RTCPeerConnection = originalPeer; globalThis.fetch = originalFetch; }
});
