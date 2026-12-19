import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { blockPrimary, readVoiceSettings, recordVoiceEvent, resetVoiceTablesCache, saveVoiceSettings, voiceHealth } from "../app/niza-voice-config-db.ts";
import { chooseLiveModel } from "../lib/live-models.ts";
import { probeLiveModel } from "../lib/live-model-probe.ts";
import { summarizeComparison, transcriptAccuracy } from "../lib/live-model-compare.ts";

// Adaptador D1 mínimo sobre SQLite en memoria (datos ficticios).
function d1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE live_session_usage (session_id TEXT, owner_id TEXT, model TEXT, day TEXT, billable_seconds INTEGER DEFAULT 0, active_seconds INTEGER DEFAULT 0, standby_seconds INTEGER DEFAULT 0, estimated_cost_micros INTEGER DEFAULT 0)");
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    run: async () => { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes } }; },
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...args) }),
  });
  return { sql, prepare: q => stmt(q) };
}

test("sin fila guardada usa las variables del Worker; el panel guarda y vale para la próxima sesión", async () => {
  resetVoiceTablesCache();
  const db = d1();
  const first = await readVoiceSettings(db, { NIZA_VOICE_ROLLOUT: "off" });
  assert.equal(first.source, "env");
  assert.equal(first.config.rollout, "off");
  const saved = await saveVoiceSettings(db, { rollout: "percent", percent: 25, pilots: "a@b.cl" }, "dev@ejemplo.cl", {}, new Date("2026-12-19T12:00:00Z"));
  assert.equal(saved.percent, 25);
  const again = await readVoiceSettings(db, { NIZA_VOICE_ROLLOUT: "off" });
  assert.equal(again.source, "d1");
  assert.equal(again.config.rollout, "percent");
  assert.deepEqual(again.config.pilots, ["a@b.cl"]);
  assert.equal(again.updatedBy, "dev@ejemplo.cl");
});

test("un rechazo pausa el principal para todos; guardar la configuración lo levanta", async () => {
  resetVoiceTablesCache();
  const db = d1();
  const { config } = await readVoiceSettings(db);
  const until = await blockPrimary(db, { ...config, rollout: "all" }, "HTTP 404 model_not_found", 1_000);
  assert.equal(until, 1_000 + config.cooldownMinutes * 60_000);
  const blocked = await readVoiceSettings(db);
  assert.equal(chooseLiveModel(blocked.config, { ownerId: "o", developer: true }, blocked.blockedUntil, 2_000).model, "gpt-live-1.1");
  await saveVoiceSettings(db, {}, "dev");
  assert.equal((await readVoiceSettings(db)).blockedUntil, 0);
});

test("estado por modelo: última conexión, latencia, errores, respaldos y consumo del mes; sin texto libre", async () => {
  resetVoiceTablesCache();
  const db = d1();
  const now = 10 * 86_400_000;
  await recordVoiceEvent(db, { model: "gpt-live-1.2", kind: "rejected", ok: false, status: 404, code: "model_not_found" }, now - 3000);
  await recordVoiceEvent(db, { model: "gpt-live-1.2", kind: "fallback", ok: false, status: 404, code: "model_not_found", detail: "a gpt-live-1.1" }, now - 2900);
  await recordVoiceEvent(db, { model: "gpt-live-1.1", kind: "start", ok: true, status: 201, latencyMs: 640 }, now - 2800);
  await recordVoiceEvent(db, { model: "gpt-live-1.1", kind: "start", ok: true, status: 201, latencyMs: 700, detail: "Paciente: Juan <script>" }, now - 2700);
  db.sql.exec("INSERT INTO live_session_usage VALUES ('s1','o','gpt-live-1.1','2026-12-10',120,100,20,90000),('s2','o','gpt-live-1.2','2026-12-11',60,60,0,50000),('s3','o','gpt-live-1.2','2026-11-30',60,60,0,50000)");
  const h = await voiceHealth(db, "2026-12-01", "2027-01-01", now);
  const v11 = h.models.find(m => m.model === "gpt-live-1.1"), v12 = h.models.find(m => m.model === "gpt-live-1.2");
  assert.equal(v11.medianLatencyMs, 670);
  assert.equal(v11.starts24h, 2);
  assert.equal(v12.errors24h, 2);
  assert.equal(v12.fallbacks24h, 1);
  assert.equal(v12.lastError, "HTTP 404 · model_not_found");
  assert.equal(v12.month.sessions, 1);
  assert.equal(v11.month.amountUsd, 0.09);
  assert.ok(h.recent.every(r => !/Juan|script/.test(String(r.detail))), "texto libre no se guarda");
});

const fakeSocket = script => {
  const listeners = new Map(), sent = [];
  const ws = { sent, addEventListener: (t, l) => listeners.set(t, l), accept() {}, close() {}, send(raw) { sent.push(JSON.parse(raw)); for (const reply of script(JSON.parse(raw))) listeners.get("message")?.({ data: JSON.stringify(reply) }); } };
  return ws;
};

test("prueba real de conexión: abre, espera session.started, cierra y lee los segundos facturados", async () => {
  const ws = fakeSocket(e => e.type === "session.start" ? [{ type: "session.started", session: { id: "sess_x" } }] : e.type === "session.close" ? [{ type: "session.closed", session: { id: "sess_x" }, usage: { seconds: 2 } }] : []);
  let t = 0;
  const result = await probeLiveModel("gpt-live-1.2", "sk-test", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/live/sessions");
    assert.equal(init.headers.Upgrade, "websocket");
    return { status: 101, webSocket: ws };
  }, 2000, () => (t += 150));
  assert.deepEqual(result, { model: "gpt-live-1.2", ok: true, status: 101, code: null, startedMs: 150, closed: true, billedSeconds: 2 });
  assert.equal(ws.sent[0].session.model, "gpt-live-1.2");
  assert.equal(ws.sent[0].session.store, false);
  assert.equal(ws.sent[0].session.delegation.type, "client");
});

test("prueba de conexión rechazada: informa HTTP y código sin abrir nada", async () => {
  const result = await probeLiveModel("gpt-live-1.2", "sk-test", async () => Response.json({ error: { code: "model_not_found", message: "secreto" } }, { status: 404 }));
  assert.deepEqual(result, { model: "gpt-live-1.2", ok: false, status: 404, code: "model_not_found", startedMs: null, closed: false, billedSeconds: null });
  const err = await probeLiveModel("gpt-live-1.2", "sk", async () => ({ status: 101, webSocket: fakeSocket(e => e.type === "session.start" ? [{ type: "error", error: { code: "model_not_found" } }] : []) }), 2000);
  assert.equal(err.ok, false);
  assert.equal(err.code, "model_not_found");
});

test("banco comparativo: exactitud por palabras y resumen por modelo", () => {
  assert.equal(transcriptAccuracy("Agrega una corona de zirconio", "agrega una corona de zirconio"), 1);
  assert.equal(transcriptAccuracy("Agrega una corona de zirconio", "agrega una corona de circonio"), 0.8);
  assert.equal(transcriptAccuracy("hola", ""), 0);
  const [s] = summarizeComparison([{ model: "gpt-live-1.2", available: true, httpStatus: 201, errorCode: "", createMs: 500, startedMs: 300, phrases: [{ accuracy: 1, firstReplyMs: 800, firstInputMs: 100 }, { accuracy: 0.5, firstReplyMs: 1200, firstInputMs: 90 }], errors: 0, usage: { seconds: 40, active_seconds: 40, paused_seconds: 0 } }]);
  assert.equal(s.meanAccuracy, 0.75);
  assert.equal(s.medianFirstReplyMs, 1000);
  assert.equal(s.billedSeconds, 40);
});
