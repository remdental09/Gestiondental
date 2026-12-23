import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dictationWithNumbering } from "../lib/dental-numbering-preference.ts";
import { focusedToothReview, proposeFromTranscript } from "../lib/dictation/proposal.ts";
import { parsePerioDictation } from "../lib/dictation/perio-dictation.ts";
import { spokenToothCommand } from "../lib/dictation/perio-voice.ts";
import { guideHear, guideStart } from "../lib/dictation/perio-guide.ts";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("«Dictar» propone la pieza de la nomenclatura configurada, también en la nota", async () => {
  const said = "Se realiza restauración de resina compuesta en la pieza 14 cara oclusal.";
  const run = async numbering => (await proposeFromTranscript({ transcript: dictationWithNumbering(said, numbering), chart: [] }, null, () => {})).proposal;
  const fdi = await run("fdi"), chile = await run("chile");
  assert.deepEqual([...new Set(fdi.odontogram.map(item => item.tooth))], [14]);
  assert.match(fdi.evolution.body, /1\.4/);
  assert.deepEqual([...new Set(chile.odontogram.map(item => item.tooth))], [26]);
});

test("en el dictado de una pieza, nombrar esa misma pieza en la nomenclatura propia no cuenta como otra", () => {
  assert.deepEqual(focusedToothReview(dictationWithNumbering("Caries oclusal en la pieza 14", "fdi"), 14).otherTeeth, []);
  assert.deepEqual(focusedToothReview(dictationWithNumbering("Caries oclusal en la pieza 14", "chile"), 26).otherTeeth, []);
});

test("las rutas de «Dictar» leen la preferencia y no adivinan si no se pudo leer", () => {
  for (const file of ["app/api/dictation/structure/route.ts", "app/api/dictation/tooth-answer/route.ts"]) {
    assert.match(read(file), /readDentalNumbering\(personalIdOf\(user\)\)/);
    assert.match(read(file), /!numbering && numberingMatters\(/);
  }
  assert.match(read("components/stage-dictation.tsx"), /onInsert\(dictationWithNumbering\(text, numbering\)\)/);
});

test("el dictado del periodontograma sigue la preferencia", () => {
  const teeth = (text, numbering) => parsePerioDictation(text, numbering).teeth.map(item => item.tooth);
  assert.deepEqual(teeth("pieza 14 vestibular tres dos cuatro", "fdi"), [14]);
  assert.deepEqual(teeth("pieza 14 vestibular tres dos cuatro", "chile"), [26]);
  assert.deepEqual(teeth("pieza 14 vestibular tres dos cuatro", null), []);
  for (const numbering of ["fdi", "chile", null]) assert.deepEqual(teeth("pieza 1.4 vestibular tres dos cuatro", numbering), [14]);
  assert.equal(spokenToothCommand("pieza 14", "fdi"), 14);
  assert.equal(spokenToothCommand("pieza catorce", "chile"), 26);
  assert.equal(spokenToothCommand("pieza 14", null), null);
  assert.equal(spokenToothCommand("pieza 53", "fdi"), null);
  const start = guideStart({}).state;
  const at = numbering => { const { state } = guideHear(start, "pieza 14", "", false, numbering); return state.order[state.index]; };
  assert.equal(at("fdi"), 14);
  assert.equal(at("chile"), 26);
});
