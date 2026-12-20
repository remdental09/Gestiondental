import test from "node:test";
import assert from "node:assert/strict";
import { onSpeechStarted, onDelta, onDone } from "../lib/live-transcript-turn.ts";

const start = { turn: 0, final: false, text: "", fresh: false };

test("un ruido tras la orden no borra la transcripción ni cambia el turno (guardar presupuesto)", () => {
  let s = onDone(onDelta(onSpeechStarted(start), "Guárdalo"), "Guárdalo");
  assert.deepEqual([s.turn, s.final, s.text], [1, true, "Guárdalo"]);
  s = onSpeechStarted(s);          // eco o ruido: sin palabras
  s = onDelta(s, " ");
  s = onDone(s, "");
  assert.deepEqual([s.turn, s.final, s.text], [1, true, "Guárdalo"]);
});

test("una orden nueva con palabras sí abre turno y descarta la anterior", () => {
  let s = onDone(onSpeechStarted(start), "Guárdalo");
  s = onDelta(onSpeechStarted(s), "No");
  assert.deepEqual([s.turn, s.final, s.text], [2, false, "No"]);
  s = onDone(s, "No lo guardes todavía");
  assert.deepEqual([s.turn, s.final, s.text], [2, true, "No lo guardes todavía"]);
});

test("una frase que llega solo con done (sin deltas) también abre turno", () => {
  const s = onDone(onSpeechStarted(onDone(onSpeechStarted(start), "Hola")), "Guarda el presupuesto");
  assert.deepEqual([s.turn, s.final, s.text], [2, true, "Guarda el presupuesto"]);
});

test("el panel usa el turno sin borrar en speech_started", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(panel, /speech_started"\) \{ preparedOrderRef\.current = ""; budgetTurnRef\.current\+\+/);
  assert.match(panel, /onSpeechStarted/);
});

test("mientras habla de nuevo y no se sabe si es ruido, la orden anterior no autoriza escribir", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /budgetTranscriptFinalRef\.current=next\.final&&!next\.fresh/);
  // «Guárdalo» + «No, espera»: tras speech_started la frase vigente queda en espera hasta resolverse.
  let s = onDone(onSpeechStarted(start), "Guárdalo");
  s = onSpeechStarted(s);
  assert.equal(s.fresh, true);
  s = onDone(onDelta(s, "No"), "No, espera");
  assert.deepEqual([s.turn, s.text], [2, "No, espera"]);
});

test("un ruido sin ninguna transcripción se resuelve por tiempo y la orden vuelve a valer", async () => {
  const { onNoise } = await import("../lib/live-transcript-turn.ts");
  let s = onDone(onSpeechStarted(start), "Guárdalo");
  s = onSpeechStarted(s);            // ruido: nunca llega transcripción
  assert.equal(s.fresh, true);
  s = onNoise(s);
  assert.deepEqual([s.turn, s.final, s.text, s.fresh], [1, true, "Guárdalo", false]);
  // Si después llega una orden de verdad, abre turno nuevo aunque no hubo speech_started vigente.
  const next = onDone(onDelta(s, "No"), "No, espera");
  assert.deepEqual([next.turn, next.text], [2, "No, espera"]);
  // El mismo final repetido no abre otro turno.
  assert.deepEqual(onDone(s, "Guárdalo"), s);
});

test("eventos tardíos sin palabras no borran la orden recuperada ni abren turno", async () => {
  const { onNoise } = await import("../lib/live-transcript-turn.ts");
  let s = onNoise(onSpeechStarted(onDone(onSpeechStarted(start), "Guárdalo")));
  for (const next of [onDelta(s, " "), onDelta(s, "."), onDone(s, ""), onDone(s, " … ")]) assert.deepEqual([next.turn, next.text], [1, "Guárdalo"]);
});
