import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evolutionSavedView } from "../lib/live-evolution-return.ts";
import { liveViewFunctions } from "../lib/live-view.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const base = { saved: true, windowClosed: true, handsFree: true, micVisible: false };
const nothing = { returnToMic: false, fields: {} };

test("manos libres: tras «muéstrame» y guardar, vuelve sola al micrófono", () => {
  assert.deepEqual(evolutionSavedView(base), { returnToMic: true, fields: { backToMicrophone: true } });
});

test("si la ventana sigue abierta (no verificado), no vuelve sola y lo informa", () => {
  assert.deepEqual(evolutionSavedView({ ...base, windowClosed: false }), { returnToMic: false, fields: { reviewLeftOpen: true } });
  assert.deepEqual(evolutionSavedView({ ...base, windowClosed: false, micVisible: true }), { returnToMic: false, fields: { reviewLeftOpen: true } });
});

test("sin guardar, con pantalla (PC), con borrador o ya en el micrófono: no cambia nada", () => {
  assert.deepEqual(evolutionSavedView({ ...base, saved: false }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, handsFree: false }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, pendingDraft: true }), nothing);
  assert.deepEqual(evolutionSavedView({ ...base, micVisible: true }), nothing);
});

test("el panel aplica la regla al guardar y conserva el comprobante (parcial incluido)", () => {
  const panel = read("../components/gpt-live-panel.tsx");
  assert.match(panel, /import \{ evolutionSavedView \} from "@\/lib\/live-evolution-return"/);
  const save = panel.slice(panel.indexOf("liveDictationBridge.saveReview"), panel.indexOf('item.name === "get_evolution_guide"'));
  assert.match(save, /evolutionSavedView\(\{saved:result\.saved===true,windowClosed:result\.windowClosed===true,handsFree:floating&&nizaModeRef\.current==="manos"&&launcherUsedRef\.current,micVisible:launcherRef\.current/);
  assert.match(save, /if\(view\.returnToMic\)\{viewingRef\.current=false;returnToMicRef\.current=false;setLauncher\(true\)/);
  assert.match(save, /output=JSON\.stringify\(\{\.\.\.saved,\.\.\.view\.fields,\.\.\.follow\}\)/);
  assert.match(read("../lib/live-review-receipt.ts"), /voiceSavedClosesWindow = \(stage: ReviewReceipt\["stage"\]\): boolean => stage === "verified" \|\| stage === "partial"/);
});

test("qué dice Niza vive en la sección clínica de niza-instructions, una sola vez", () => {
  const rules = read("../lib/niza-instructions.ts");
  assert.match(rules, /engines: "clinico", text: "Manos libres tras guardar una evolución: si save_clinical_review trae backToMicrophone=true/);
  assert.match(rules, /con partial=true, también lo que quedó pendiente/);
  assert.match(rules, /reviewLeftOpen=true[^"]*«¿Vuelvo a manos libres\?»; con su sí llama show_microphone/);
  assert.doesNotMatch(read("../lib/live-evolution-return.ts"), /«¿Vuelvo a manos libres\?»/);
});

test("«vuelve al dictado» tras mirar una evolución guardada también vuelve al micrófono", () => {
  const mic = liveViewFunctions.find(fn => fn.name === "show_microphone");
  assert.match(mic.description, /«vuelve al dictado» después de mirar una evolución ya guardada/);
});
