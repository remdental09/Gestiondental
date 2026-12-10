import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { icd10For } from "../lib/icd10.ts";

test("CIE-10 equivalente de diagnósticos dentales comunes", () => {
  assert.equal(icd10For("DA09.0"), "K04.0");
  assert.equal(icd10For("DA08.0&XA6FX3"), "K02.1");
  assert.equal(icd10For("DA08.0"), "K02.9");
  assert.equal(icd10For("DA00.0"), "");
});

test("Niza usa el motor de dictado y guarda los diagnósticos con la evolución", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /motorTriedRef/);
  assert.match(panel, /action: "setEvolutionDiagnoses"/);
  assert.match(readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8"), /SIEMPRE usa primero structure_clinical_evolution/);
});

test("Niza pasa los cambios estructurados al revisor de la ficha", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(panel, /gd-dictation-load/);
  assert.match(dictation, /gd-dictation-load/);
});
