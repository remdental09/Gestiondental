import { test } from "node:test";
import assert from "node:assert/strict";
import { voiceFlow, voiceRoute } from "../lib/niza-flow.ts";

function setup(t) {
  const saved = globalThis.document;
  globalThis.document = { hidden: false, querySelectorAll: () => [] };
  t.after(() => {
    if (saved) globalThis.document = saved;
    else delete globalThis.document;
  });
  const stats = {
    until: 0,
    executionMs: 0,
    recognitionMs: 300,
    totalMs: 0,
    recent: [],
    localOrders: 0,
    followUps: 0,
    aiMs: 0,
    rejected: 0,
    withoutWake: 0,
  };
  let tick = 1234;
  const calls = [],
    notes = [],
    cloud = [],
    screen = { patientId: 1, section: "Pacientes", tab: "odontograma" };
  const remote = {
    heard: async (text) => {
      cloud.push(text);
      return true;
    },
    cancel() {},
    audio: { clear() {} },
  };
  const run = {
    execute: async (s) => {
      calls.push(s);
      return !s.includes("incierto");
    },
  };
  const flow = voiceFlow(
    { screen: () => screen, notice: (s) => notes.push(s) },
    stats,
    (s, c) => run.execute(s, c),
    remote,
    () => tick,
  );
  return {
    flow,
    calls,
    notes,
    cloud,
    stats,
    screen,
    remote,
    run,
    advance: (ms) => {
      tick += ms;
    },
    say: (s, confidence = 1) => flow.heard(s, [{ conf: confidence }], 0),
  };
}
test("el PC resuelve órdenes directas con IA activa y separa negaciones", () => {
  for (const s of [
    "anda inicio",
    "anda presupuesto",
    "anda a la agenda",
    "ingresa al o don to grama",
    "señala el campo Estado general",
    "muestra los números",
    "señala el número treinta y uno",
    "ingresa al odontograma y anda a la pieza dos punto uno",
    "baja",
    "sigue bajando",
    "amplía",
    "mueve el cursor hacia la derecha",
    "no, vuelve a la anterior",
  ])
    assert.equal(voiceRoute(s, false, true), "local", s);
  assert.equal(
    voiceRoute("me puedes mostrar por favor la agenda", false, true),
    "api",
  );
  assert.equal(
    voiceRoute("me puedes mostrar por favor la agenda", false, false),
    "local",
  );
  for (const s of [
    "no abre la agenda",
    "nunca pulsa guardar",
    "espera",
    "[unk]",
    "abre la ficha de [unk]",
  ])
    assert.equal(voiceRoute(s, false, true), "reject", s);
});
test("una secuencia continúa durante ocho segundos desde el último éxito, sin enviar audio", async (t) => {
  const h = setup(t);
  await h.say("abre el odontograma");
  assert.equal(h.calls.length, 0);
  h.flow.partial("niza ingresa al odontograma");
  assert.equal(h.notes.at(-1), "Preparando · odontograma");
  assert.equal(h.calls.length, 0);
  await h.say("Nisa ingresa al odontograma");
  h.advance(7999);
  await h.say("anda a la pieza dos punto uno");
  h.advance(5000);
  await h.say("ahora la de la derecha");
  await h.say("no vuelve a la anterior");
  h.advance(8000);
  await h.say("señala el número uno");
  assert.equal(h.calls.length, 4);
  assert.equal(h.stats.followUps, 3);
  assert.deepEqual(h.cloud, []);
});
test("la continuación nunca autoriza clic, datos, cambio de ficha, confirmación o nube", async (t) => {
  const h = setup(t);
  for (const s of [
    "pulsa el número uno",
    "pulsa guardar",
    "confirmo",
    "abre la ficha de Carlos Soto",
    "señala el botón guardar",
    "[unk] por favor",
    "haz clic",
    "arrastra",
    "me podrías decir dónde está el odontograma",
  ]) {
    await h.say("Niza muestra los números");
    const n = h.calls.length;
    await h.say(s);
    assert.equal(h.calls.length, n, s);
    assert.equal(h.stats.until, 0, s);
  }
  assert.equal(h.cloud.length, 0);
});
test("un cambio de pantalla, Detente o pestaña oculta invalidan las continuaciones", async (t) => {
  const h = setup(t);
  await h.say("Niza abre el odontograma");
  h.screen.patientId = 2;
  await h.say("baja");
  await h.say("Niza muestra los números");
  h.flow.cancel();
  await h.say("sube");
  await h.say("Niza abre el odontograma");
  document.hidden = true;
  await h.say("Niza baja");
  assert.equal(h.calls.length, 3);
  assert.equal(h.stats.until, 0);
});
test("no repite una acción fallida ni delega una activación dudosa", async (t) => {
  const h = setup(t);
  await h.say("niza señala el botón incierto");
  await h.say("niza abre la agenda", 0.4);
  await h.say("niza [unk] por favor", 0.5);
  assert.equal(h.calls.length, 1);
  assert.equal(h.cloud.length, 0);
  await h.say("niza me puedes mostrar por favor el odontograma");
  assert.equal(h.cloud.length, 1);
});
test("la cancelación no reactiva la escucha al llegar un resultado atrasado", async (t) => {
  const h = setup(t);
  let finish;
  h.remote.heard = () =>
    new Promise((res) => {
      finish = res;
    });
  const pending = h.say("niza me puedes mostrar por favor el odontograma");
  h.flow.cancel();
  finish(true);
  await pending;
  assert.equal(h.stats.until, 0);
  await h.say("baja");
  assert.equal(h.calls.length, 0);
});
