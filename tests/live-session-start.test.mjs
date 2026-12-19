import test from "node:test";
import assert from "node:assert/strict";
import { createLiveSessionStarter } from "../lib/live-session-start.ts";
import { liveIntelligence, fallbackIntelligence } from "../lib/live-intelligence.ts";

const intelligence = liveIntelligence();
const fail = (status = 404, code = "model_not_found", param = null) => Response.json({ error: { code, param } }, { status });
const success = () => Response.json({ session: { id: "synthetic" } }, { status: 201 });
const fixture = responses => {
  const calls = [];
  return { calls, open: async (model, backend) => { calls.push([model, backend]); assert.ok(responses.length, "unexpected extra session"); return responses.shift(); } };
};

test("intenta 1.2 y conserva backend al recuperar el 404 de la captura", async () => {
  let time = 0;
  const start = createLiveSessionStarter(() => time);
  const f = fixture([fail(), success(), success(), success()]);
  const result = await start(f.open, intelligence);
  assert.equal(result.model, "gpt-live-1.1");
  assert.equal(result.upstream.status, 201);
  assert.deepEqual(result.intelligence, intelligence);
  await start(f.open, intelligence);
  time += 5 * 60_000;
  assert.equal((await start(f.open, intelligence)).model, "gpt-live-1.2");
  assert.deepEqual(f.calls, [
    ["gpt-live-1.2", intelligence], ["gpt-live-1.1", intelligence],
    ["gpt-live-1.1", intelligence], ["gpt-live-1.2", intelligence],
  ]);
});

test("1.2 disponible: una sola sesión; rechazo específico de backend: no baja la voz", async () => {
  const start = createLiveSessionStarter();
  const f = fixture([success(), fail(404, "model_not_found", "session.delegation.responses.model"), success()]);
  assert.equal((await start(f.open, intelligence)).model, "gpt-live-1.2");
  const result = await start(f.open, intelligence);
  assert.equal(result.model, "gpt-live-1.2");
  assert.deepEqual(f.calls, [["gpt-live-1.2", intelligence], ["gpt-live-1.2", intelligence], ["gpt-live-1.2", fallbackIntelligence()]]);
});

test("si ambos modelos requieren fallback, no hay más de tres intentos", async () => {
  const start = createLiveSessionStarter();
  const f = fixture([fail(404, "model_not_found", "session.model"), fail(), success()]);
  const result = await start(f.open, intelligence);
  assert.equal(result.model, "gpt-live-1.1");
  assert.deepEqual(f.calls, [["gpt-live-1.2", intelligence], ["gpt-live-1.1", intelligence], ["gpt-live-1.1", fallbackIntelligence()]]);
});

test("no reintenta autenticación, límite, SDP, herramientas, 5xx ni conexión perdida", async () => {
  for (const response of [fail(401), fail(429), fail(500), fail(400, "invalid_request_error", "transport.sdp"), fail(400, "invalid_request_error", "session.delegation.responses.tools[0]")]) {
    const f = fixture([response]);
    const result = await createLiveSessionStarter()(f.open, intelligence);
    assert.equal(result.upstream.status, response.status);
    assert.equal(f.calls.length, 1);
  }
  let attempts = 0;
  await assert.rejects(() => createLiveSessionStarter()(async () => { attempts++; throw Error("network"); }, intelligence), /network/);
  assert.equal(attempts, 1);
});

test("si la voz anterior también falla, no oculta el error ni insiste", async () => {
  const f = fixture([fail(), fail(), fail()]);
  const result = await createLiveSessionStarter()(f.open, intelligence);
  assert.equal(result.upstream.ok, false);
  assert.equal(f.calls.length, 3);
});
