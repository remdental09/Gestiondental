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
    assert.equal(model, "gpt-live-1.1", "Live 1.2 debe permanecer deshabilitado");
    assert.ok(responses.length, "unexpected extra session"); return responses.shift();
  } };
};

test("abre exclusivamente 1.1, incluso en sesiones sucesivas", async () => {
  const f = fixture([success(), success()]);
  for (let n = 0; n < 2; n++) {
    const result = await startLiveWithFallback(f.open, intelligence);
    assert.equal(result.model, "gpt-live-1.1");
    assert.equal(result.upstream.status, 201);
    assert.deepEqual(result.intelligence, intelligence);
  }
  assert.deepEqual(f.calls, [["gpt-live-1.1", intelligence], ["gpt-live-1.1", intelligence]]);
});

test("rechazo del backend: conserva 1.1 y reintenta una sola vez con inteligencia anterior", async () => {
  for (const failure of [fail(), fail(404, "model_not_found", "session.delegation.responses.model")]) {
    const f = fixture([failure, success()]);
    const result = await startLiveWithFallback(f.open, intelligence);
    assert.equal(result.model, "gpt-live-1.1");
    assert.deepEqual(f.calls, [["gpt-live-1.1", intelligence], ["gpt-live-1.1", fallbackIntelligence()]]);
  }
});

test("rechazo explícito de voz: no cambia a 1.2 ni insiste", async () => {
  const f = fixture([fail(404, "model_not_found", "session.model")]);
  const result = await startLiveWithFallback(f.open, intelligence);
  assert.equal(result.upstream.status, 404);
  assert.equal(f.calls.length, 1);
});

test("no reintenta autenticación, límite, SDP, herramientas, 5xx ni conexión perdida", async () => {
  for (const response of [fail(401), fail(429), fail(500), fail(400, "invalid_request_error", "transport.sdp"), fail(400, "invalid_request_error", "session.delegation.responses.tools[0]")]) {
    const f = fixture([response]);
    const result = await startLiveWithFallback(f.open, intelligence);
    assert.equal(result.upstream.status, response.status);
    assert.equal(f.calls.length, 1);
  }
  let attempts = 0;
  await assert.rejects(() => startLiveWithFallback(async () => { attempts++; throw Error("network"); }, intelligence), /network/);
  assert.equal(attempts, 1);
});

test("si el backend anterior también falla, preserva el error", async () => {
  const f = fixture([fail(), fail()]);
  const result = await startLiveWithFallback(f.open, intelligence);
  assert.equal(result.upstream.ok, false);
  assert.equal(f.calls.length, 2);
});
