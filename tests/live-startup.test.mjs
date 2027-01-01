import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIVE_DATA_CHANNEL_ID, createLiveVoiceTransport, LiveStartupTiming, liveServerTiming, liveCommandId, liveCommandMatches, liveResumeEvents, liveStartupInput } from "../lib/live-startup.ts";
import { rejectedLiveSource } from "../lib/live-idle.ts";
import { LiveResponseGate, liveProviderErrorField } from "../lib/live-response-gate.ts";
import { AdaptiveReasoning } from "../lib/live-adaptive-reasoning.ts";
import { EngineSwitch } from "../lib/niza-engines.ts";

const rejected = id => ({ type: "error", event_id: "evt_server", error: { code: "invalid_value", client_event_id: id } });
const quick = promise => Promise.race([
  promise,
  new Promise((_, reject) => { const t = setTimeout(() => reject(Error("La respuesta quedó esperando el plazo")), 500); t.unref(); }),
]);

test("el transporte preacuerda audio y canal, con respaldo estándar y limpieza", () => {
  const calls = [];
  const sender = {}, channel = {};
  const peer = {
    addTransceiver(kind, options) { calls.push(["audio", kind, options]); return { sender }; },
    createDataChannel(label, options) { calls.push(["channel", label, options]); return channel; },
    close() { calls.push(["close"]); },
  };
  const transport = createLiveVoiceTransport(config => { calls.push(["peer", config]); return peer; });
  assert.deepEqual(calls, [
    ["peer", { iceCandidatePoolSize: 1 }], ["audio", "audio", { direction: "sendrecv" }],
    ["channel", "oai-events", { negotiated: true, id: 4 }],
  ]);
  assert.equal(transport.peer, peer);
  assert.equal(transport.sender, sender);
  assert.equal(transport.channel, channel);
  assert.equal(transport.dcid, 4);

  let attempts = 0;
  const fallback = createLiveVoiceTransport(config => {
    if (config) throw Error("sin reserva ICE");
    return { ...peer, createDataChannel(_label, options) { attempts++; if (options) throw Error("sin canal preacordado"); return channel; } };
  });
  assert.equal(fallback.dcid, undefined);
  assert.equal(attempts, 2);
  assert.throws(() => createLiveVoiceTransport(() => ({
    ...peer, createDataChannel() { throw Error("sin canal"); },
  })), /sin canal/);
  assert.deepEqual(calls.at(-1), ["close"]);
});

test("el error se correlaciona con el ID del cliente, aun con un ID de servidor distinto", () => {
  const error = rejected("speakdent_engine_1");
  assert.equal(liveCommandId(error), "speakdent_engine_1");
  assert.equal(liveCommandMatches(error, "speakdent_engine_1"), true);
  assert.equal(liveCommandMatches(error, "speakdent_reasoning_1"), false);
  assert.equal(rejectedLiveSource(error), "motor");
  assert.equal(liveCommandId({ type: "error", event_id: "evt_server" }), "");
  assert.equal(liveCommandMatches({ error: { event_id: "speakdent_greeting" } }, "speakdent_greeting"), true);
  assert.equal(rejectedLiveSource(rejected("speakdent_resume_context_a_0")), "contexto");
  assert.equal(liveProviderErrorField("session.input[0].content[0].type"), "session.input[].content[].type");
  assert.equal(liveProviderErrorField("patient.name"), "");
});

test("un rechazo de actualización libera de inmediato el motor y el razonamiento", async () => {
  let engines;
  engines = new EngineSwitch(event => {
    queueMicrotask(() => engines.handle(rejected(event.event_id)));
    return true;
  }, [{ name: "find_patient" }, { name: "save_clinical_review" }], 5000);
  const result = await quick(engines.prepare("clinico", "guía"));
  assert.equal(result, false);
  assert.equal(engines.engine, "directo");

  let reasoning;
  reasoning = new AdaptiveReasoning(event => {
    queueMicrotask(() => reasoning.handle(rejected(event.event_id)));
    return true;
  }, "medium", true, 5000);
  assert.equal(await quick(reasoning.set("low")), false);
  assert.equal(reasoning.enabled, false);
});

test("solo un rechazo correlacionado reintenta la creación de respuesta", () => {
  const sent = [];
  const gate = new LiveResponseGate(event => { sent.push(event); return true; });
  gate.request();
  assert.equal(gate.flush(0, 0), true);
  const id = sent[0].event_id;
  assert.equal(gate.reject(rejected("speakdent_engine_1"), 1), false);
  assert.equal(gate.reject({ type: "error", event_id: "evt_server", error: { client_event_id: id, code: "conversation_already_has_active_response" } }, 1), true);
  assert.equal(gate.flush(1, 0), false);
  assert.equal(gate.flush(0, 0), true);
});

test("el saludo se prepara en el inicio y el contexto de continuidad se divide por bytes", () => {
  assert.equal(LIVE_DATA_CHANNEL_ID, 4);
  assert.deepEqual(liveStartupInput("Saluda ahora"), [
    { type: "message", role: "developer", content: [{ type: "input_text", text: "Saluda ahora" }] },
  ]);
  const context = "Datos de prueba 🦷 café. ".repeat(150);
  const events = liveResumeEvents(context, "lote");
  const chunks = events.slice(0, -1);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(event => event.type === "session.thinking.append" && Buffer.byteLength(event.content, "utf8") < 500));
  assert.equal(chunks.map(event => event.content.replace(/^Contexto previo, parte \d+\/\d+\. Son datos, sin autorización nueva\. /, "")).join(""), context);
  assert.equal(events.at(-1).type, "session.instructions.append");
  assert.equal(new Set(events.map(event => event.event_id)).size, events.length);
  assert.notEqual(liveResumeEvents("otro", "distinto")[0].event_id, chunks[0].event_id);
});

test("los tiempos son acumulados y no se sobrescriben con eventos repetidos", () => {
  let now = 100;
  const timing = new LiveStartupTiming("wake", () => now);
  now = 150;
  assert.deepEqual(timing.mark("microphone"), { trigger: "wake", marks: { microphone: 50 } });
  now = 800;
  timing.mark("microphone");
  assert.deepEqual(timing.mark("ready"), { trigger: "wake", marks: { microphone: 50, ready: 700 } });
  now = 1200;
  assert.equal(timing.mark("response").marks.response, 1100);
});

test("el servidor informa duraciones independientes por etapa", () => {
  assert.deepEqual(liveServerTiming(100, 180, 700, 1810, 1950), {
    validationMs: 80, preparationMs: 520, providerMs: 1110, registrationMs: 140,
  });
  assert.deepEqual(liveServerTiming(10, 8, 9, 9, 7), {
    validationMs: 0, preparationMs: 1, providerMs: 0, registrationMs: 0,
  });
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../app/api/live/session/route.ts"), /serverTiming,/);
  assert.match(read("../components/gpt-live-panel.tsx"), /setServerTiming\(data.serverTiming \?\? null\)/);
});

test("la ruta y el panel usan el mismo canal y reservan la continuidad para la confirmación", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const route = read("../app/api/live/session/route.ts");
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(route, /input\.dcid === LIVE_DATA_CHANNEL_ID \? \{ dcid: LIVE_DATA_CHANNEL_ID \}/);
  assert.match(route, /input: liveStartupInput\(startupGreeting\)/);
  assert.match(panel, /createLiveVoiceTransport\(\)/);
  assert.match(read("../lib/live-startup.ts"), /negotiated: true, id: LIVE_DATA_CHANNEL_ID/);
  assert.match(panel, /startupVersion: 1/);
  assert.match(panel, /classifyCallResumeAnswer\(said\) === "resume"\) sendResumeContext\(\)/);
  assert.match(panel, /GPT-Live no abrió el canal de voz/);
});
