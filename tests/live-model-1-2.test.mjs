import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GPT_LIVE_MODEL, isSpeakDentLiveModel, estimateLiveCostMicros } from "../lib/live-usage.ts";

test("las sesiones usan solo 1.1 y registran el modelo efectivo", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.equal(GPT_LIVE_MODEL, "gpt-live-1.1");
  assert.match(route, /model: voiceModel/);
  assert.match(route, /\.bind\(sessionId, voiceOwner, voiceModel,/);
  assert.match(route, /voice: "marin"/);
  assert.match(route, /await startLiveWithFallback\(/);
});

test("el reporte conserva costos de ambas versiones y excluye otros modelos", () => {
  assert.equal(isSpeakDentLiveModel("gpt-live-1.1"), true);
  assert.equal(isSpeakDentLiveModel("gpt-live-1.2"), true);
  assert.equal(isSpeakDentLiveModel("gpt-realtime"), false);
  assert.equal(isSpeakDentLiveModel(null), false);
  assert.equal(estimateLiveCostMicros(60, 60), 70000);
});
