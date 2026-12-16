import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evolutionSavedView, EVOLUTION_ASK_BACK_NOTE, EVOLUTION_BACK_TO_MIC_NOTE } from "../lib/live-evolution-return.ts";
import { liveViewFunctions } from "../lib/live-view.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const base = { saved: true, windowClosed: true, handsFree: true, micVisible: false };

test("manos libres: tras «muéstrame» y guardar, vuelve sola al micrófono", () => {
  assert.deepEqual(evolutionSavedView(base), { returnToMic: true, note: EVOLUTION_BACK_TO_MIC_NOTE });
  assert.match(EVOLUTION_BACK_TO_MIC_NOTE, /no llames show_app ni show_microphone/);
});

test("si no se pudo verificar y la ventana sigue abierta, no vuelve sola: pregunta", () => {
  assert.deepEqual(evolutionSavedView({ ...base, windowClosed: false }), { returnToMic: false, note: EVOLUTION_ASK_BACK_NOTE });
  assert.deepEqual(evolutionSavedView({ ...base, windowClosed: false, micVisible: true }), { returnToMic: false, note: EVOLUTION_ASK_BACK_NOTE });
  assert.match(EVOLUTION_ASK_BACK_NOTE, /¿Vuelvo a manos libres\?/);
});

test("sin guardar, con pantalla (PC), con borrador o ya en el micrófono: no cambia nada", () => {
  const nothing = { returnToMic: false, note: "" };
  assert.deepEqual(evolutionSavedView({ ...base, saved: false }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, handsFree: false }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, pendingDraft: true }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, micVisible: true }), nothing);
});

test("el panel aplica la regla al guardar la evolución por voz", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /import \{ evolutionSavedView \} from "@\/lib\/live-evolution-return"/);
  const save = panel.slice(panel.indexOf("liveDictationBridge.saveReview"), panel.indexOf('item.name === "get_evolution_guide"'));
  assert.match(save, /evolutionSavedView\(\{saved:result\.saved===true,windowClosed:result\.windowClosed===true,handsFree:floating&&nizaModeRef\.current==="manos"&&launcherUsedRef\.current,micVisible:launcherRef\.current/);
  assert.match(save, /if\(view\.returnToMic\)\{viewingRef\.current=false;returnToMicRef\.current=false;setLauncher\(true\)/);
  // La ventana del dictado sigue cerrándose sola solo tras un guardado verificado o parcial.
  assert.match(read("../lib/live-review-receipt.ts"), /voiceSavedClosesWindow = \(stage: ReviewReceipt\["stage"\]\): boolean => stage === "verified" \|\| stage === "partial"/);
});

test("«vuelve al dictado» tras mirar una evolución guardada también vuelve al micrófono", () => {
  const mic = liveViewFunctions.find(fn => fn.name === "show_microphone");
  assert.match(mic.description, /«vuelve al dictado» después de mirar una evolución ya guardada/);
});
