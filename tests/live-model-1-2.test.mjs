import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GPT_LIVE_MODEL, isSpeakDentLiveModel, estimateLiveCostMicros } from "../lib/live-usage.ts";

test("las sesiones nuevas usan el modelo 1.2 en la API y en el registro", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.equal(GPT_LIVE_MODEL, "gpt-live-1.2");
  assert.match(route, /model: GPT_LIVE_MODEL/);
  assert.match(route, /\.bind\(sessionId, voiceOwner, GPT_LIVE_MODEL,/);
  assert.match(route, /voice: "marin"/);
});

test("el reporte conserva costos de ambas versiones y excluye otros modelos", () => {
  assert.equal(isSpeakDentLiveModel("gpt-live-1.1"), true);
  assert.equal(isSpeakDentLiveModel("gpt-live-1.2"), true);
  assert.equal(isSpeakDentLiveModel("gpt-realtime"), false);
  assert.equal(isSpeakDentLiveModel(null), false);
  assert.equal(estimateLiveCostMicros(60, 60), 70000);
});
