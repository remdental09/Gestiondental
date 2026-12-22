import { test } from "node:test";
import assert from "node:assert/strict";
import { wav } from "../lib/niza-silent-client.ts";
import { createTrialBudget } from "../scripts/niza-trial-budget.cjs";

// Solo Request/Response en memoria. El transporte se sustituye incluso en los rechazos.
const origin = "http://127.0.0.1:41826";
function order(samples = 16000, headers = {}) {
  return new Request(origin + "/api/niza/native", {
    method: "POST",
    headers: {
      origin,
      "x-niza-mode": "silent",
      "content-type": samples ? "audio/wav" : "application/json",
      ...headers,
    },
    body: samples
      ? wav(new Float32Array(samples))
      : JSON.stringify({
          transcript: "Niza, señala el botón de la izquierda",
          boxes: [[0, 0, 50, 50, "botón"]],
        }),
  });
}
function simulation(fetcher) {
  let attempts = 0;
  const options = {
    key: "prueba",
    fetcher: async (url, init) => {
      attempts++;
      if (fetcher) return fetcher(url, init);
      if (url.endsWith("/transcriptions"))
        return Response.json({ text: "Niza, ingresa al odontograma" });
      const plan =
        JSON.parse(init.body).model === "gpt-6-luna"
          ? { action: "tab", value: "odontograma" }
          : { action: "visual", value: "0" };
      return Response.json({
        status: "completed",
        usage: { input_tokens: 123, output_tokens: 7 },
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: JSON.stringify(plan) }],
          },
        ],
      });
    },
  };
  return { options, attempts: () => attempts };
}

test("separación de llamadas, segundos y tokens por modelo solo en la sesión", async () => {
  const budget = createTrialBudget(),
    sim = simulation();
  assert.equal((await budget.respond(order(24000), sim.options)).status, 200);
  const result = await budget.respond(order(0), sim.options);
  assert.equal(result.status, 200);
  assert.doesNotMatch(
    await result.text(),
    /prueba|tokens|audioSeconds|maxCalls/i,
  );
  assert.deepEqual(budget.usage(), {
    maxCalls: 40,
    maxAudioSeconds: 120,
    calls: 3,
    audioCalls: 1,
    audioSeconds: 1.5,
    luna: { calls: 1, inputTokens: 123, outputTokens: 7, missing: 0 },
    terra: { calls: 1, inputTokens: 123, outputTokens: 7, missing: 0 },
  });
  budget.usage().luna.calls = 0;
  assert.equal(budget.usage().calls, 3);
  assert.equal(createTrialBudget().usage().calls, 0);
});

test("si solo queda una llamada se rechaza la voz antes de transcribir y cabe un señalamiento", async () => {
  const budget = createTrialBudget(),
    sim = simulation();
  for (let i = 0; i < 19; i++)
    assert.equal((await budget.respond(order(), sim.options)).status, 200);
  assert.equal((await budget.respond(order(0), sim.options)).status, 200);
  assert.equal((await budget.respond(order(), sim.options)).status, 429);
  assert.equal(sim.attempts(), 39);
  assert.equal((await budget.respond(order(0), sim.options)).status, 200);
  for (const req of [order(0), order()])
    assert.equal((await budget.respond(req, sim.options)).status, 429);
  assert.equal(sim.attempts(), 40);
  assert.equal(budget.usage().calls, 40);
});

test("la duración sale del WAV validado y el último clip que cabe sí se interpreta", async () => {
  const budget = createTrialBudget(),
    sim = simulation();
  for (let i = 0; i < 9; i++)
    assert.equal(
      (await budget.respond(order(192000), sim.options)).status,
      200,
    );
  assert.equal((await budget.respond(order(184000), sim.options)).status, 200);
  assert.equal(budget.usage().audioSeconds, 119.5);
  assert.equal((await budget.respond(order(8001), sim.options)).status, 429);
  assert.equal(sim.attempts(), 20);
  assert.equal((await budget.respond(order(8000), sim.options)).status, 200);
  assert.equal((await budget.respond(order(), sim.options)).status, 429);
  assert.equal((await budget.respond(order(0), sim.options)).status, 429);
  assert.equal(budget.usage().audioSeconds, 120);
  assert.equal(sim.attempts(), 22);
});

test("sin gasto por origen, modo y WAV inválidos. Los fallos remotos sí se cuentan", async () => {
  const budget = createTrialBudget();
  const sim = simulation(async () => new Response("", { status: 401 }));
  for (const bad of [
    order(16000, { origin: "https://example.invalid" }),
    order(16000, { "x-niza-mode": "" }),
  ])
    assert.equal((await budget.respond(bad, sim.options)).status, 403);
  assert.equal((await budget.respond(order(1), sim.options)).status, 400);
  assert.equal(sim.attempts(), 0);
  assert.equal((await budget.respond(order(), sim.options)).status, 401);
  assert.equal((await budget.respond(order(0), sim.options)).status, 401);
  assert.equal(budget.usage().calls, 2);
  assert.equal(budget.usage().audioCalls, 1);
  assert.equal(budget.usage().luna.calls, 0);
  assert.equal(budget.usage().terra.missing, 1);
});

test("una petición por vez y 30 por minuto entre todas las pestañas, sin reiniciar el total", async () => {
  let clock = 0;
  const budget = createTrialBudget({ now: () => clock }),
    sim = simulation();
  const first = budget.respond(order(0), sim.options);
  assert.equal((await budget.respond(order(), sim.options)).status, 429);
  assert.equal((await first).status, 200);
  for (let i = 1; i < 30; i++)
    assert.equal((await budget.respond(order(0), sim.options)).status, 200);
  clock = 59999;
  assert.equal((await budget.respond(order(0), sim.options)).status, 429);
  assert.equal(sim.attempts(), 30);
  clock = 60000;
  assert.equal((await budget.respond(order(0), sim.options)).status, 200);
  assert.equal(budget.usage().calls, 31);
});
