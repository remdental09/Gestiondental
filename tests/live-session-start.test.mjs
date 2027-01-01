import test from "node:test";
import assert from "node:assert/strict";
import { startLiveWithFallback } from "../lib/live-session-start.ts";
import { liveIntelligence, fallbackIntelligence } from "../lib/live-intelligence.ts";

const intelligence = liveIntelligence();
const fail = (status = 404, code = "model_not_found", param = null) => Response.json({ error: { code, param } }, { status });
const success = () => Response.json({ session: { id: "synthetic" } }, { status: 201 });
const fixture = responses => {
  const calls = [];
  return { calls, open: async (model, backend) => {
    calls.push([model, backend]);
    assert.ok(responses.length, "unexpected extra session"); return responses.shift();
  } };
};
const primary = { model: "gpt-live-1.2", fallback: "gpt-live-1.1" };
const only11 = { model: "gpt-live-1.1", fallback: null };

test("abre el modelo elegido y no repite una sesión exitosa", async () => {
  const f = fixture([success(), success()]);
  for (const choice of [primary, only11]) {
    const result = await startLiveWithFallback(f.open, intelligence, choice);
    assert.equal(result.model, choice.model);
    assert.equal(result.fellBack, false);
    assert.equal(result.attempts.length, 1);
  }
  assert.deepEqual(f.calls.map(c => c[0]), ["gpt-live-1.2", "gpt-live-1.1"]);
});

test("1.2 rechazado (404 model_not_found, como el 18-dic): una sola vez a 1.1 con la misma delegación", async () => {
  for (const failure of [fail(404, "model_not_found", "session.model"), fail(404, "model_not_found"), fail(403), fail(503, "server_error"), fail(429, "rate_limit_exceeded"), fail(400, "unsupported_parameter", "session.speech_eagerness")]) {
    const f = fixture([failure, success()]);
    const result = await startLiveWithFallback(f.open, intelligence, primary);
    assert.equal(result.model, "gpt-live-1.1");
    assert.equal(result.fellBack, true);
    assert.deepEqual(f.calls, [["gpt-live-1.2", intelligence], ["gpt-live-1.1", intelligence]]);
    assert.deepEqual(result.attempts.map(a => [a.model, a.ok]), [["gpt-live-1.2", false], ["gpt-live-1.1", true]]);
  }
});

test("sin respaldo (apagado o ya en 1.1): no cambia de modelo", async () => {
  const f = fixture([fail(404, "model_not_found", "session.model")]);
  const result = await startLiveWithFallback(f.open, intelligence, { model: "gpt-live-1.2", fallback: null });
  assert.equal(result.upstream.status, 404);
  assert.equal(f.calls.length, 1);
});

test("rechazo del backend de delegación: conserva la voz y reintenta una vez con la inteligencia anterior", async () => {
  const f = fixture([fail(404, "model_not_found", "session.delegation.responses.model"), success()]);
  const result = await startLiveWithFallback(f.open, intelligence, primary);
  assert.equal(result.model, "gpt-live-1.2");
  assert.equal(result.fellBack, false);
  assert.deepEqual(f.calls, [["gpt-live-1.2", intelligence], ["gpt-live-1.2", fallbackIntelligence()]]);
});

test("model_not_found sin campo en 1.1: prueba la delegación anterior", async () => {
  const f = fixture([fail(), success()]);
  const result = await startLiveWithFallback(f.open, intelligence, only11);
  assert.deepEqual(f.calls, [["gpt-live-1.1", intelligence], ["gpt-live-1.1", fallbackIntelligence()]]);
  assert.equal(result.upstream.status, 201);
});

test("nunca más de tres intentos ni bucles: 1.2 → 1.1 → delegación anterior", async () => {
  const f = fixture([fail(), fail(), fail()]);
  const result = await startLiveWithFallback(f.open, intelligence, primary);
  assert.equal(result.upstream.ok, false);
  assert.deepEqual(f.calls.map(c => c[0]), ["gpt-live-1.2", "gpt-live-1.1", "gpt-live-1.1"]);
  assert.deepEqual(f.calls[2][1], fallbackIntelligence());
});

test("no cambia ante clave inválida, SDP o herramientas mal formadas, ni ante un corte de red (podría existir la sesión)", async () => {
  for (const response of [fail(401, "invalid_api_key"), fail(400, "invalid_request_error", "transport.sdp"), fail(400, "invalid_request_error", "session.delegation.responses.tools[0]")]) {
    const f = fixture([response]);
    const result = await startLiveWithFallback(f.open, intelligence, primary);
    assert.equal(result.upstream.status, response.status);
    assert.equal(f.calls.length, 1);
  }
  let attempts = 0;
  await assert.rejects(() => startLiveWithFallback(async () => { attempts++; throw Error("network"); }, intelligence, primary), /network/);
  assert.equal(attempts, 1);
});
