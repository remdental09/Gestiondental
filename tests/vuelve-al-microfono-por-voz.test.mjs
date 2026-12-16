import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { endsWithReturnToMic, isReturnToMicPhrase } from "../lib/live-return-phrase.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("la orden completa de volver al micrófono o a manos libres se reconoce", () => {
  for (const text of ["Vuelve al micrófono", "Niza, vuelve al micrófono.", "vuelve a manos libres", "Vuelve al modo manos libres", "pasa a manos libres", "pantalla del micrófono", "volver al micrófono por favor", "listo, vuelve a manos libres", "vuelve al dictado"])
    assert.equal(isReturnToMicPhrase(text), true, text);
  assert.equal(endsWithReturnToMic("Ya la vi. Vuelve al micrófono"), true);
});

test("solo la frase entera cuenta: dictados, preguntas y otras órdenes no la activan", () => {
  for (const text of ["el micrófono de la radiografía", "abre la evolución", "vuelve a la ficha de Pérez", "manos libres no me gusta", "muéstrame la evolución", "vuelve al micrófono de la radiografía", "pasa a la agenda", "ve a presupuestos", "cierra la ficha", "micrófono"])
    assert.equal(endsWithReturnToMic(text), false, text);
});

test("el panel la ejecuta solo, sin esperar al modelo, y no mueve nada con un borrador o revisión abierta", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /else if \(phrase && endsWithReturnToMic\(phrase\)\) returnToMicByVoiceRef\.current\(\)/);
  assert.match(panel, /else if \(endsWithReturnToMic\(text\)\) returnToMicByVoiceRef\.current\(\)/);
  const fn = panel.slice(panel.indexOf("const returnToMicByVoice = () =>"), panel.indexOf("const returnToMicByVoiceRef"));
  assert.match(fn, /if \(!floating \|\| !launcherUsedRef\.current \|\| launcherRef\.current \|\| draftRef\.current\) return;/);
  assert.match(fn, /liveDictationBridge\.isReviewOpen\(\) \|\| saving\.current \|\| liveDictationBridge\.isSaving/);
  assert.match(fn, /closeFinishedDialogs\(\);\s*setLauncher\(true\);/);
});
