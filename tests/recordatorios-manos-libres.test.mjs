import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { currentNizaMode, publishNizaMode, NIZA_MODE_EVENT } from "../lib/install-app.ts";

const source = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("en manos libres no sale ni suena ningún recordatorio, y lo vencido no salta al volver", () => {
  const reminders = source("components/reminders.tsx");
  assert.match(reminders, /currentNizaMode\(\) === "manos"/);
  assert.match(reminders, /addEventListener\(NIZA_MODE_EVENT, sync\)/);
  assert.match(reminders, /const current = handsFree \? undefined : due\[0\]/, "con manos libres no hay ventana, campanita ni voz");
  assert.match(reminders, /quietRef\.current = \[\.\.\.quietRef\.current, \.\.\.fresh\]/, "lo que venció en manos libres queda callado");
  assert.match(reminders, /if \(!enabled \|\| !handsFree\) return;[\s\S]{0,400}void rescheduleQuiet\(items\)/, "los que se repiten pasan en silencio a su siguiente hora (Codex)");
  assert.match(reminders, /if \(handsFree\) \{ try \{ window\.speechSynthesis\?\.cancel\(\)/, "la voz en curso se corta al pasar a manos libres (Codex)");
  assert.match(reminders, /return \(\) => \{ if \(timer\) window\.clearTimeout\(timer\)/, "la voz que aún no empieza se cancela (Codex)");
  assert.match(source("components/gpt-live-panel.tsx"), /publishNizaMode\(nizaMode\)/, "el panel publica el modo vigente");
});

test("el modo de Niza se publica para los demás componentes", () => {
  assert.equal(currentNizaMode(), null, "sin pantalla no hay modo");
  assert.equal(NIZA_MODE_EVENT, "gd-niza-mode");
  assert.equal(typeof publishNizaMode, "function");
});
