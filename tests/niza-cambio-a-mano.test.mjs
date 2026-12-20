import assert from "node:assert/strict";
import test from "node:test";
import { HAND_QUIET_MS, HandChangeWatch } from "../lib/live-hand-change.ts";

const agenda = { section: "Agenda" };
const ficha = { section: "Ficha clínica", tab: "Odontograma", patient: "Ana Prueba", patientId: 7 };
const quiet = { open: true, working: false, sinceToolMs: HAND_QUIET_MS + 1 };

test("un cambio de pantalla sin que Niza opere se avisa una sola vez", () => {
  const watch = new HandChangeWatch();
  watch.observe(agenda, quiet);
  assert.equal(watch.take(), undefined);
  watch.observe(ficha, quiet);
  const note = watch.take();
  assert.match(note, /cambió la pantalla a mano/);
  assert.match(note, /Agenda/);
  assert.match(note, /Odontograma/);
  assert.equal(watch.take(), undefined, "una sola vez");
});

test("lo que Niza misma navega no se avisa (en curso o recién terminado)", () => {
  const watch = new HandChangeWatch();
  watch.observe(agenda, quiet);
  watch.observe(ficha, { ...quiet, working: true });
  assert.equal(watch.take(), undefined);
  watch.observe(agenda, { ...quiet, sinceToolMs: 500 });
  assert.equal(watch.take(), undefined);
});

test("varios cambios a mano seguidos se resumen del primero al último", () => {
  const watch = new HandChangeWatch();
  watch.observe(agenda, quiet);
  watch.observe({ section: "Pacientes" }, quiet);
  watch.observe(ficha, quiet);
  const note = watch.take();
  assert.match(note, /de «Agenda» a «Ficha clínica › Odontograma › Ana Prueba»/);
});

test("sin sesión abierta no avisa, y volver al punto de partida no es un cambio", () => {
  const watch = new HandChangeWatch();
  watch.observe(agenda, quiet);
  watch.observe(ficha, { ...quiet, open: false });
  assert.equal(watch.take(), undefined);
  watch.observe(agenda, quiet);
  watch.observe(ficha, quiet);
  assert.equal(watch.take(), undefined, "terminó donde empezó");
});

test("una orden nueva de Niza borra el aviso pendiente y reset limpia todo", () => {
  const watch = new HandChangeWatch();
  watch.observe(agenda, quiet);
  watch.observe(ficha, quiet);
  watch.observe({ section: "Pacientes" }, { ...quiet, working: true });
  assert.equal(watch.take(), undefined);
  watch.observe(ficha, quiet);
  watch.reset();
  assert.equal(watch.take(), undefined);
});
