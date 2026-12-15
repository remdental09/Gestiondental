// Luis, 15-dic-2026: «NO OBLIGUES A LLENAR TODO EL ODONTOGRAMA». Al evolucionar, el odontograma es opcional y nunca frena el guardado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingData } from "../lib/dictation/proposal.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("«Falta (opcional)» ya no pide hallazgos de piezas", () => {
  const base = { evolution: { title: "Evolución", body: "Motivo y relato\nControl." }, odontogram: [], budget: [], perio: [], clarifications: [] };
  assert.ok(!missingData(base).some((item) => /Hallazgos|pieza con hallazgo/.test(item)));
});

test("la hoja de cambios del odontograma deja guardar sin elegir ninguna pieza", () => {
  const sheet = read("../components/evolution-changes-sheet.tsx");
  assert.doesNotMatch(sheet, /disabled=\{busy \|\| chosen\.length === 0\}/, "el botón principal no se bloquea sin piezas");
  assert.match(sheet, /chosen\.length === 0 \? \{ action: "skip" \}/);
  assert.match(sheet, /Guardar sin cambiar el odontograma/);
  assert.doesNotMatch(sheet, /Toca una pieza para incluirla/);
});

test("por voz, una pieza incompleta o en duda no bloquea: guarda la nota sin tocar el odontograma", () => {
  const src = read("../components/clinical-dictation.tsx");
  const plan = src.split("const getVoicePlan = (): VoiceReviewPlan =>")[1].split("voiceAmendRef")[0];
  // Solo identidad, revisión ocupada o evolución inválida son bloqueos duros; lo del odontograma va después y solo hace noteOnly.
  assert.match(plan, /const hardBlockCount = blockedReasons\.length;/);
  const soft = plan.split("const hardBlockCount = blockedReasons.length;")[1];
  assert.match(soft, /El odontograma contiene advertencias/);
  assert.match(soft, /contradicciones clínicas con el odontograma/);
  assert.match(plan, /ready:hardBlockCount===0/);
});
