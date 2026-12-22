import test from "node:test";
import assert from "node:assert/strict";
import { nativeEngine } from "../lib/niza-native.ts";
import { nativeSequence, splitNativeSteps } from "../lib/niza-steps.ts";
import { silentSequence } from "../lib/niza-silent.ts";
import { silentResponse } from "../lib/niza-silent-api.ts";
import { wav } from "../lib/niza-silent-client.ts";

const compound =
  "Niza, abre la ficha de Carlos Soto, entra al odontograma y selecciona la pieza dos punto uno.";
const two = "Ingresa al odontograma y anda a la pieza dos punto uno";
const plans = [
  { action: "patient", value: "Carlos Soto" },
  { action: "tab", value: "odontograma" },
  { action: "tooth", value: "2.1" },
];
const normalized =
  "abre la ficha de carlos soto y luego abre la pestaña de odontograma y luego abre la pieza 2.1";
const reply = (transcript, steps) => ({
  transcript,
  steps,
  plan: steps[0],
  model: "ensayo",
});

test("divide órdenes con pausas sin partir un número o etiqueta compuesta", () => {
  assert.deepEqual(splitNativeSteps(two), [
    "abre odontograma",
    "abre pieza dos punto uno",
  ]);
  for (const text of [compound, compound.replaceAll(",", "")])
    assert.deepEqual(splitNativeSteps(text), [
      "abre la ficha de carlos soto",
      "abre odontograma",
      "abre pieza dos punto uno",
    ]);
  for (const command of [
    "abre finanzas y auditoria",
    "abre examenes y pases",
    "senala el numero treinta y uno",
    "senala el boton guardar y continuar",
    "ve al principio",
    "ve al final",
    "no, vuelve a la anterior",
  ])
    assert.deepEqual(splitNativeSteps(command), [command]);
  assert.deepEqual(
    nativeSequence(splitNativeSteps("abre la pestaña de perio y luego amplía")),
    [{ kind: "tab", tab: "periodontograma" }, { kind: "stay" }],
  );
  assert.equal(
    nativeSequence(
      splitNativeSteps("abre la agenda y abre inicio y baja y amplía"),
    ).length,
    4,
  );
});

test("ningún paso se inicia si la secuencia mezcla pulsaciones, confirmaciones o varios pacientes", () => {
  for (const tail of [
    "pulsa el número uno",
    "selecciona el número uno",
    "haz clic",
    "sigue bajando",
    "confirmo",
    "abre la ficha de Otra Persona",
    "elimina la ficha",
    "abre la pieza 2.9",
    "abre inicio y abre agenda y baja y amplía",
  ])
    assert.equal(
      nativeSequence(splitNativeSteps(two + " y " + tail)),
      null,
      tail,
    );
});

test("una operación por cláusula, cada número, tipo y destino deben corresponder", () => {
  assert.equal(silentSequence(reply(compound, plans)), normalized);
  assert.equal(
    silentSequence(reply(two, plans.slice(1))),
    "abre la pestaña de odontograma y luego abre la pieza 2.1",
  );
  assert.equal(
    silentSequence({
      transcript: "Niza señala el número 21",
      plan: { action: "point_number", value: "21" },
    }),
    "señala el número 21",
  );
  for (const r of [
    reply(compound, plans.slice(0, 2)),
    { ...reply(compound, plans), plan: plans[1] },
    { transcript: two, plan: plans[1] },
    reply(two, [plans[1], { action: "tooth", value: "21" }]),
    reply(two, [plans[1], { action: "point_number", value: "21" }]),
    reply(two, [{ action: "tab", value: "pagos" }, plans[2]]),
    reply(two, [{ action: "confirm", value: "" }, plans[2]]),
    reply(two, [{ action: "visual", value: "0" }, plans[2]]),
    reply(two.replace("anda", "no vayas"), plans.slice(1)),
    reply(two.replace("anda", "señala"), plans.slice(1)),
    reply(compound.replace("Carlos Soto", "Juan Soto"), plans),
    {
      transcript: "Niza señala el botón Agenda",
      plan: { action: "point_button", value: "Agenda y pulsa guardar" },
    },
    {
      transcript: "Niza, abre odontograma",
      plan: { action: "tab", value: "periodontograma" },
    },
  ])
    assert.equal(silentSequence(r), null, JSON.stringify(r));
});

test("la API simulada propone varias acciones en una respuesta y rechaza un plan truncado o inseguro", async () => {
  const url = "http://127.0.0.1:41826";
  async function check(transcript, value, expectedCount) {
    let calls = 0;
    const response = await silentResponse(
      new Request(url + "/api/niza/native", {
        method: "POST",
        body: wav(new Float32Array(16000)),
        headers: {
          origin: url,
          "X-Niza-Mode": "silent",
          "Content-Type": "audio/wav",
        },
      }),
      {
        key: "test",
        fetcher: async (endpoint, init) => {
          calls++;
          if (endpoint.endsWith("/transcriptions"))
            return Response.json({ text: transcript });
          const body = JSON.parse(init.body);
          const steps = body.text.format.schema.properties.steps;
          assert.equal(steps.minItems, 3);
          assert.equal(steps.maxItems, 3);
          assert.ok(
            !steps.items.properties.action.enum.includes("press_number"),
          );
          assert.ok(!steps.items.properties.action.enum.includes("confirm"));
          return Response.json({
            status: "completed",
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: JSON.stringify(value) }],
              },
            ],
          });
        },
      },
    );
    assert.equal(calls, expectedCount);
    return response;
  }
  const good = await check(compound, { steps: plans }, 2);
  assert.equal(good.status, 200);
  assert.equal(silentSequence(await good.json()), normalized);
  for (const value of [
    plans[0],
    { steps: plans.slice(0, 2) },
    {
      steps: [
        ...plans.slice(0, 2),
        { action: "press_button", value: "Guardar" },
      ],
    },
  ])
    assert.equal((await check(compound, value, 2)).status, 422);
  assert.equal(
    (await check("Niza abre la agenda y baja y amplía y sube y reduce", {}, 1))
      .status,
    422,
  );
});

// Adaptador de prueba de la pantalla. La selección sólo se da por válida
// si el ejecutor lee el botón con aria-pressed=true para el FDI solicitado.
function session(t, opts = {}) {
  let view = opts.initial ?? { section: "Inicio" };
  const visits = [],
    notices = [];
  const values = {
    innerWidth: 1024,
    innerHeight: 768,
    getComputedStyle: () => ({ visibility: "visible" }),
    document: {
      hidden: false,
      createElement: () => ({
        style: {},
        dataset: {},
        setAttribute() {},
        remove() {},
      }),
      querySelectorAll: (selector) =>
        selector.includes('data-tooth-cell="21"') && view.tooth === 21
          ? [
              {
                closest: () => null,
                getClientRects: () => [{}],
                getAttribute: () => "true",
              },
            ]
          : [],
    },
  };
  for (const [key, value] of Object.entries(values)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else delete globalThis[key];
    });
  }
  const engine = nativeEngine({
    patients: () => opts.people ?? [{ id: 2, name: "Carlos Soto" }],
    screen: () => view,
    blocked: () => false,
    notice: (msg) => notices.push(msg),
    navigate: (dest) => {
      visits.push(dest);
      if (opts.failAt === visits.length) return false;
      view = { section: "Ficha clínica", ...dest };
      return true;
    },
  });
  return { engine, visits, notices };
}
test("mismo ejecutor para una secuencia local y otra interpretada, desde Inicio y desde Evoluciones", async (t) => {
  const { engine, visits } = session(t);
  for (const command of [
    compound,
    compound.replaceAll(",", ""),
    "Niza " + silentSequence(reply(compound, plans)),
    "Niza " + two,
  ]) {
    const before = visits.length;
    assert.equal(await engine.hear(command, 1), true, command);
    const result = visits.slice(before);
    assert.deepEqual(
      result.map((v) => v.tab),
      command.endsWith(two)
        ? ["odontograma", "odontograma"]
        : ["evoluciones", "odontograma", "odontograma"],
    );
    assert.ok(result.every((v) => v.patientId === 2));
    assert.equal(result.at(-1).tooth, 21);
  }
});
test("no se navega si hay homónimos ni se aceptan clics al final", async (t) => {
  const { engine, visits } = session(t, {
    people: [
      { id: 1, name: "Carlos Soto" },
      { id: 2, name: "Carlos Soto" },
    ],
  });
  assert.equal(await engine.hear(compound.replaceAll(",", ""), 1), false);
  assert.equal(
    await engine.hear("Niza abre la agenda y pulsa el número uno", 1),
    false,
  );
  assert.deepEqual(visits, []);
});
test("si se rechaza un paso informa el avance y cancela el resto", async (t) => {
  const { engine, visits, notices } = session(t, { failAt: 2 });
  assert.equal(await engine.hear(compound.replaceAll(",", ""), 1), false);
  assert.equal(visits.length, 2);
  assert.match(notices.at(-1), /1\/3/);
});
test("Detente descarta los pasos pendientes durante una transición", async (t) => {
  const { engine, visits } = session(t);
  const request = engine.hear(compound, 1);
  assert.equal(visits.length, 1);
  engine.stop();
  assert.equal(await request, false);
  assert.equal(visits.length, 1);
});
test("ocultar la página durante una navegación cancela el recorrido", async (t) => {
  const { engine, visits } = session(t);
  const request = engine.hear(compound, 1);
  document.hidden = true;
  assert.equal(await request, false);
  assert.equal(visits.length, 1);
});
