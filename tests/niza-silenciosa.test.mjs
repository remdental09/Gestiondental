import test from "node:test";
import assert from "node:assert/strict";
import { silentCommand, validPlan, MAX_SAMPLES } from "../lib/niza-silent.ts";
import { VoiceWindow, wav, silentListener } from "../lib/niza-silent-client.ts";
import { silentResponse } from "../lib/niza-silent-api.ts";

const say = (action, value, transcript) =>
  silentCommand({ action, value }, transcript);
test("órdenes de navegación, señalamiento, ratón y confirmación limitada", () => {
  assert.equal(
    say("tooth", "2.1", "Niza, llévame a la pieza dos punto uno."),
    "abre la pieza 2.1",
  );
  assert.equal(
    say("tooth", "9", "Nisa, anda a la pieza nueve"),
    "abre la pieza 2.1",
  );
  assert.equal(
    say("point_tooth", "3.6", "Niza, señala la 3.6"),
    "señala la pieza 3.6",
  );
  assert.equal(
    say(
      "point_number",
      "117",
      "Niza, señala el campo número ciento diecisiete",
    ),
    "señala el campo número 117",
  );
  assert.equal(
    say("tab", "odontograma", "Quiero revisar el odontograma"),
    "abre la pestaña de odontograma",
  );
  assert.equal(
    say("section", "Agenda", "Niza, muéstrame la agenda"),
    "abre Agenda",
  );
  assert.equal(
    say("cursor", "derecha", "Mueve el cursor a la derecha"),
    "mueve el cursor hacia derecha",
  );
  assert.equal(say("confirm", "", "Niza, confirmo."), "confirmo");
  assert.equal(
    say("press_button", "Guardar", "Niza, pulsa el botón guardar."),
    "pulsa el boton guardar",
  );
});
test("un modelo no puede inventar clics, confirmaciones, números ni destinos", () => {
  for (const args of [
    ["press_number", "6", "Niza señala el número seis"],
    ["press_number", "6", "Niza pulsa el número siete"],
    ["press_button", "Guardar", "Niza señala el botón guardar"],
    ["press_button", "Guardar", "Niza no pulses guardar"],
    ["point_number", "30", "Niza señala la pieza treinta"],
    ["confirm", "", "Niza guarda"],
    ["tooth", "2.1", "Niza anda a la pieza veintiuno"],
    ["tooth", "9", "Niza señala el número nueve"],
    ["tooth", "2.1", "Niza anda a la pieza dos punto uno o tres punto seis"],
    ["tooth", "3.6", "Niza, revisa el odontograma"],
    ["tab", "agenda y guarda", "Niza abre la agenda"],
    ["section", "https://ejemplo.invalid", "abre el enlace"],
    ["live", "", "Niza necesito hablar contigo"],
  ])
    assert.equal(say(...args), null, JSON.stringify(args));
  assert.equal(validPlan({ action: "script", value: "" }), false);
});
test("ventana de voz recortada sin audio anterior, datos incompletos ni órdenes demasiado largas", () => {
  const audio = new VoiceWindow();
  for (let i = 1; i <= 330; i++)
    audio.add({
      end: i * 0.04,
      samples: new Float32Array(640).fill(i <= 25 ? 1 : 0.25),
    });
  const clip = audio.slice(1, 2);
  assert.equal(clip.byteLength, 32044);
  assert.equal(new DataView(clip).getInt16(44, true), 8192);
  assert.equal(audio.slice(-1, 1), null);
  assert.equal(audio.slice(0, 13), null);
  audio.clear();
  assert.equal(audio.slice(1, 2), null);
});
const root = "http://127.0.0.1:41826";
const request = (data = wav(new Float32Array(16000)), headers = {}) =>
  new Request(root + "/api/niza/native", {
    method: "POST",
    body: data,
    headers: {
      origin: root,
      "x-niza-mode": "silent",
      "content-type":
        typeof data === "string" ? "application/json" : "audio/wav",
      ...headers,
    },
  });
const result = (action, value) =>
  Response.json({
    status: "completed",
    usage: { input_tokens: 100, output_tokens: 20 },
    output: [
      {
        type: "message",
        content: [
          { type: "output_text", text: JSON.stringify({ action, value }) },
        ],
      },
    ],
  });
test("solo Transcribe y Responses con salida restringida, sin Live ni datos de ficha", async () => {
  const endpoints = [],
    usage = [];
  const response = await silentResponse(
    request(undefined, { "x-niza-view": "dato-privado" }),
    {
      key: "dummy",
      track: async (item) => usage.push(item),
      fetcher: async (url, init) => {
        endpoints.push(url);
        if (url.endsWith("/transcriptions")) {
          assert.equal(init.body.get("model"), "gpt-transcribe");
          assert.equal(init.body.get("file").size, 32044);
          assert.deepEqual(init.body.getAll("languages[]"), ["es"]);
          return Response.json({ text: "Niza, ve a la pieza 2.1" });
        }
        const data = JSON.parse(init.body);
        assert.equal(data.model, "gpt-6-luna");
        assert.equal(data.text.format.strict, true);
        assert.equal(data.store, false);
        assert.equal(data.reasoning.effort, "none");
        assert.equal(data.input.includes("dato-privado"), false);
        return result("tooth", "2.1");
      },
    },
  );
  assert.equal(response.status, 200);
  assert.deepEqual(endpoints, [
    "https://api.openai.com/v1/audio/transcriptions",
    "https://api.openai.com/v1/responses",
  ]);
  assert.deepEqual(usage, [
    { calls: 1, audioSeconds: 1 },
    { calls: 1 },
    { calls: 0, inputTokens: 100, outputTokens: 20 },
  ]);
  assert.equal((await response.json()).plan.action, "tooth");
});
test("Terra recibe geometría y tipos sin enviar imágenes, nombres ni valores", async () => {
  const input = JSON.stringify({
    transcript: "señala el botón a la izquierda",
    boxes: [[0, 3, 10, 20, "botón"]],
    patient: "privado",
  });
  const response = await silentResponse(request(input), {
    key: "test",
    fetcher: async (url, init) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      const data = JSON.parse(init.body);
      assert.equal(data.model, "gpt-6.1-terra");
      assert.equal(data.input.includes("privado"), false);
      return result("visual", "0");
    },
  });
  assert.equal(response.status, 200);
  const denied = await silentResponse(request(input), {
    key: "test",
    fetcher: async () => result("press_number", "1"),
  });
  assert.equal(denied.status, 422);
});
test("rechazo de origen, cuota, audio, activación y respuestas inválidas sin fuga de clave", async () => {
  let count = 0;
  const options = {
    key: "clave-ficticia",
    fetcher: async () => {
      count++;
      return Response.json({ text: "ruido de fondo" });
    },
  };
  for (const [req, status] of [
    [request(undefined, { origin: "https://outside.example" }), 403],
    [request(undefined, { "x-niza-mode": "" }), 403],
    [request(wav(new Float32Array(MAX_SAMPLES + 1))), 413],
    [request(new Uint8Array(26000)), 400],
    [request("{}"), 400],
  ]) {
    assert.equal((await silentResponse(req, options)).status, status);
  }
  assert.equal(
    (
      await silentResponse(request(), {
        ...options,
        allowed: async () => false,
      })
    ).status,
    429,
  );
  assert.equal(count, 0);
  assert.equal((await silentResponse(request(), options)).status, 422);
  assert.equal(count, 1);
  const failure = await silentResponse(request(), {
    ...options,
    fetcher: async () => new Response("clave-ficticia", { status: 401 }),
  });
  assert.equal(failure.status, 401);
  assert.doesNotMatch(await failure.text(), /clave-ficticia/);
});

test("sin activación no sale audio y una respuesta tardía nunca toca otra ficha", async (t) => {
  const screen = {
    section: "Ficha clínica",
    tab: "odontograma",
    patientId: 1,
    patient: "dato privado",
  };
  const old = globalThis.document;
  globalThis.document = { hidden: false, querySelectorAll: () => [] };
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  });
  let release;
  const pending = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/niza/native");
    assert.equal(options.headers["X-Niza-View"], "odontograma");
    assert.equal(
      JSON.stringify(options.headers).includes(screen.patient),
      false,
    );
    assert.ok(options.body instanceof ArrayBuffer);
    await new Promise((resolve) => {
      release = resolve;
    });
    return Response.json({
      transcript: "Niza abre la agenda",
      plan: { action: "section", value: "agenda" },
    });
  });
  const actions = [];
  const data = {
    recent: [],
    executed: 0,
    rejected: 0,
    aiOrders: 0,
    visualOrders: 0,
  };
  const listener = silentListener(
    { screen: () => screen, notice() {} },
    data,
    async (action) => {
      actions.push(action);
      return true;
    },
  );
  const hear = (text, conf = 1) => {
    listener.audio.add({ samples: new Float32Array(16000), end: 1 });
    return listener.heard(
      text,
      [{ word: "niza", start: 0, end: 0.7, conf }],
      0,
    );
  };
  await hear("abre la agenda");
  await hear("Niza abre la agenda", 0.3);
  assert.equal(pending.mock.callCount(), 0);
  const first = hear("niza abre la agenda");
  screen.patientId = 2;
  release();
  await first;
  assert.deepEqual(actions, []);
  const cancelled = hear("niza abre la agenda");
  listener.cancel();
  release();
  await cancelled;
  assert.deepEqual(actions, []);
  const third = hear("niza abre la agenda");
  release();
  await third;
  assert.deepEqual(actions, ["Niza abre Agenda"]);
});
