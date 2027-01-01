import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { GPT_LIVE_MODEL, isSpeakDentLiveModel, estimateLiveCostMicros } from "../lib/live-usage.ts";
import { chooseLiveModel, DEFAULT_LIVE_MODEL_CONFIG, estimateModelCostMicros, isVoiceModelRejection, liveModelConfigFromEnv, modelSessionFields, normalizeLiveModelConfig, rolloutBucket } from "../lib/live-models.ts";

test("principal 1.2 y respaldo 1.1; la ruta registra el modelo efectivo", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.equal(GPT_LIVE_MODEL, "gpt-live-1.2");
  assert.equal(DEFAULT_LIVE_MODEL_CONFIG.primary, "gpt-live-1.2");
  assert.equal(DEFAULT_LIVE_MODEL_CONFIG.fallback, "gpt-live-1.1");
  assert.match(route, /model: voiceModel/);
  assert.match(route, /\.bind\(sessionId, voiceOwner, voiceModel,/);
  assert.match(route, /voice: "marin"/);
  assert.match(route, /await startLiveWithFallback\(\s*openSession, liveIntelligence\(env\), modelChoice/);
  assert.match(route, /chooseLiveModel\(voiceSettings\.config/);
});

test("ningún archivo de la app escribe el identificador de voz a mano (fuente única lib/live-models.ts)", () => {
  const offenders = [];
  const walk = dir => { for (const e of readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
    const path = dir + e.name;
    if (e.isDirectory()) walk(path + "/");
    else if (/\.(ts|tsx)$/.test(e.name) && path !== "../lib/live-models.ts" && path !== "../lib/live-model-compare.ts") {
      if (/["'`]gpt-live-1\.[12]["'`]/.test(readFileSync(new URL(path, import.meta.url), "utf8"))) offenders.push(path);
    }
  } };
  for (const dir of ["../app/", "../components/", "../lib/"]) walk(dir);
  assert.deepEqual(offenders, []);
});

test("el reporte conserva costos de ambas versiones y excluye otros modelos", () => {
  assert.equal(isSpeakDentLiveModel("gpt-live-1.1"), true);
  assert.equal(isSpeakDentLiveModel("gpt-live-1.2"), true);
  assert.equal(isSpeakDentLiveModel("gpt-realtime"), false);
  assert.equal(isSpeakDentLiveModel(null), false);
  assert.equal(estimateLiveCostMicros(60, 60), 70000);
});

test("tarifas oficiales verificadas el 19-dic-2026: 1.1 y 1.2 iguales en audio; video de 1.2 a US$0,07 solo mientras se comparte", () => {
  assert.equal(estimateModelCostMicros("gpt-live-1.1", 60, 60), 70000);
  assert.equal(estimateModelCostMicros("gpt-live-1.2", 60, 60), 70000);
  assert.equal(estimateModelCostMicros("gpt-live-1.2", 120, 0, 60), 120000);
  assert.equal(estimateModelCostMicros("gpt-live-1.1", 120, 0, 60), 100000, "1.1 no tiene video");
  assert.equal(estimateLiveCostMicros(60, 0, "gpt-live-1.2"), 50000);
});

test("despliegue gradual: pilotos y desarrolladores primero; porcentaje estable; interruptor vuelve a 1.1 al instante", () => {
  const pilot = normalizeLiveModelConfig({ rollout: "pilot", pilots: "Colega@Ejemplo.cl, otro@ejemplo.cl" });
  assert.equal(chooseLiveModel(pilot, { ownerId: "x", email: "colega@ejemplo.cl" }).model, "gpt-live-1.2");
  assert.equal(chooseLiveModel(pilot, { ownerId: "x", email: "nadie@ejemplo.cl" }).model, "gpt-live-1.1");
  assert.equal(chooseLiveModel(pilot, { ownerId: "x", email: "dev@ejemplo.cl", developer: true }).model, "gpt-live-1.2");
  const off = normalizeLiveModelConfig({ ...pilot, primaryEnabled: false });
  assert.deepEqual(chooseLiveModel(off, { ownerId: "x", developer: true }), { model: "gpt-live-1.1", fallback: null, reason: "disabled" });
  const half = normalizeLiveModelConfig({ rollout: "percent", percent: 50 });
  const ids = Array.from({ length: 400 }, (_, i) => "owner-" + i);
  const share = ids.filter(id => chooseLiveModel(half, { ownerId: id }).model === "gpt-live-1.2").length / ids.length;
  assert.ok(share > 0.4 && share < 0.6, "≈50 %: " + share);
  assert.equal(rolloutBucket("owner-7"), rolloutBucket("owner-7"));
  const all = normalizeLiveModelConfig({ rollout: "all" });
  assert.deepEqual(chooseLiveModel(all, { ownerId: "x" }), { model: "gpt-live-1.2", fallback: "gpt-live-1.1", reason: "all" });
  assert.equal(chooseLiveModel(normalizeLiveModelConfig({ rollout: "all", autoFallback: false }), { ownerId: "x" }).fallback, null);
});

test("tras un rechazo el principal queda en pausa (sin insistir) hasta que vence", () => {
  const all = normalizeLiveModelConfig({ rollout: "all" });
  assert.equal(chooseLiveModel(all, { ownerId: "x" }, 2000, 1000).reason, "cooldown");
  assert.equal(chooseLiveModel(all, { ownerId: "x" }, 2000, 1000).model, "gpt-live-1.1");
  assert.equal(chooseLiveModel(all, { ownerId: "x" }, 500, 1000).model, "gpt-live-1.2");
});

test("configuración inválida vuelve a valores seguros; respaldo distinto del principal; video siempre apagado", () => {
  const c = normalizeLiveModelConfig({ primary: "gpt-5", fallback: "gpt-live-1.2", rollout: "todos", percent: 900, speechEagerness: "rapidisimo", visualEnabled: true, cooldownMinutes: -3 });
  assert.equal(c.primary, "gpt-live-1.2");
  assert.equal(c.fallback, "gpt-live-1.1");
  assert.equal(c.rollout, "pilot");
  assert.equal(c.percent, 100);
  assert.equal(c.speechEagerness, null);
  assert.equal(c.visualEnabled, false);
  assert.equal(c.cooldownMinutes, 1);
  assert.equal(liveModelConfigFromEnv({ NIZA_VOICE_PRIMARY: "gpt-live-1.1", NIZA_VOICE_FALLBACK: "gpt-live-1.1" }).fallback, "gpt-live-1.2");
  assert.equal(liveModelConfigFromEnv({ NIZA_VOICE_PRIMARY_ENABLED: "0" }).primaryEnabled, false);
});

test("speech_eagerness solo se envía a 1.2 y solo si se configuró", () => {
  const eager = normalizeLiveModelConfig({ speechEagerness: "low" });
  assert.deepEqual(modelSessionFields("gpt-live-1.2", eager), { speech_eagerness: "low" });
  assert.deepEqual(modelSessionFields("gpt-live-1.1", eager), {});
  assert.deepEqual(modelSessionFields("gpt-live-1.2", DEFAULT_LIVE_MODEL_CONFIG), {});
});

test("qué rechazos pasan al respaldo", () => {
  const r = (status, code = "", param = "") => isVoiceModelRejection({ status, code, param });
  assert.equal(r(404, "model_not_found"), true);
  assert.equal(r(404, "model_not_found", "session.model"), true);
  assert.equal(r(400, "unsupported_parameter", "session.speech_eagerness"), true);
  assert.equal(r(403), true);
  assert.equal(r(429, "rate_limit_exceeded"), true);
  assert.equal(r(502), true);
  assert.equal(r(401, "invalid_api_key"), false);
  assert.equal(r(400, "invalid_request_error", "transport.sdp"), false);
  assert.equal(r(404, "model_not_found", "session.delegation.responses.model"), false);
});
