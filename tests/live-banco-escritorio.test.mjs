import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COMPARISON_PHRASES, DESKTOP_PHRASES, phraseBank, transcriptAccuracy } from "../lib/live-model-compare.ts";

test("el banco de escritorio tiene 30 órdenes con ids únicos y seguros para nombres de archivo", () => {
  assert.equal(DESKTOP_PHRASES.length, 30);
  assert.equal(new Set(DESKTOP_PHRASES.map(p => p.id)).size, 30);
  for (const phrase of DESKTOP_PHRASES) {
    assert.match(phrase.id, /^[a-z0-9]+$/);
    assert.ok(phrase.text.length > 5 && phrase.text.length < 160);
    assert.ok(!/\t|\n/.test(phrase.text), "el flujo de GitHub separa id y texto con un tabulador");
  }
});

test("phraseBank elige el banco por nombre y el básico por defecto", () => {
  assert.equal(phraseBank("escritorio"), DESKTOP_PHRASES);
  assert.equal(phraseBank(undefined), COMPARISON_PHRASES);
  assert.equal(phraseBank("basico"), COMPARISON_PHRASES);
});

test("el documento de prueba trae una fila por cada orden del banco", () => {
  const doc = readFileSync(new URL("../docs/NIZA-PRUEBA-ESCRITORIO.md", import.meta.url), "utf8");
  for (const phrase of DESKTOP_PHRASES) {
    const said = phrase.text.replace(/\.$/, "");
    assert.ok(doc.includes(said.slice(0, 18)), "falta en el documento: " + phrase.text);
  }
  assert.equal(transcriptAccuracy("abre pacientes", "Abre pacientes."), 1);
});
