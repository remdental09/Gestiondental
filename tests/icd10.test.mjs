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

test("La fecha clínica dictada viaja con el relato a la ficha y se limpia si no hay fecha", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  // Niza envía la fecha solo si la dictó con formato válido; si no, undefined.
  assert.match(panel, /gd-dictation-load",\{detail:\{patientId,transcript,clinicalDate:typeof args\.clinicalDate === "string" && \/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(args\.clinicalDate\) \? args\.clinicalDate : undefined\}\}/);
  // La ficha la usa como fecha de atención (la guarda en evolución, periodonto y prestaciones) y, sin fecha, la deja vacía (hoy).
  assert.match(dictation, /setAttentionDate\(typeof detail\?\.clinicalDate === "string" && \/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(detail\.clinicalDate\) \? detail\.clinicalDate : ""\)/);
  assert.match(dictation, /attentionDate \? \{ clinicalDate:/);
});
