import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spokenRut } from "../lib/live-patient-intake.ts";
import { LiveRutGuard } from "../lib/live-rut-guard.ts";

// Luis, 21-dic-2026: «le dicto 15, 625, 601-3 o 15.625.601-3 y no lo logra entender».
const R = "15.625.601-3";

test("el parser lee el RUT en todas las formas en que llega transcrito", () => {
  for (const said of [
    "15, 625, 601-3", "15.625.601-3", "15,625,601-3", "15 625 601-3", "15625601-3", "15-625-601-3", "1-5-6-2-5-6-0-1-3",
    "15.625.601 guion 3", "15.625.601 guión tres", "15, 625, 601, guion 3", "15 625 601 3",
    "quince millones seiscientos veinticinco mil seiscientos uno guion tres",
    "quince, seiscientos veinticinco, seiscientos uno guion tres",
    "quince seiscientos veinticinco seiscientos uno guion tres",
    "uno cinco seis dos cinco seis cero uno guion tres", "15 millones 625 mil 601 guion 3",
    "root 15.625.601-3", "el rut es 15.625.601-3",
  ]) assert.deepEqual(spokenRut(said), { status: "ok", rut: R }, said);
});

test("el dígito verificador se comprueba, nunca se corrige", () => {
  assert.deepEqual(spokenRut("15.625.601-4"), { status: "invalid", heard: "15.625.601-4" });
  assert.deepEqual(spokenRut("15-625-601-k"), { status: "invalid", heard: "15.625.601-K" });
  assert.deepEqual(spokenRut("quince millones seiscientos veinticinco mil seiscientos uno guion ka"), { status: "invalid", heard: "15.625.601-K" });
  assert.equal(spokenRut("15.625.601").status, "missing_dv");
});

test("el ingreso por voz encuentra el RUT aunque la frase traiga otras palabras", () => {
  for (const said of ["Es el 15.625.601-3", "El 15, 625, 601-3.", "Ya, 15.625.601-3", "Sí, 15, 625, 601, guion 3",
    "Ingresa a Juan Pérez, 15.625.601-3", "15.625.601-3, ingrésalo", "Ya, quince millones seiscientos veinticinco mil seiscientos uno, guion tres"]) {
    const result = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, said, true, undefined, true);
    assert.equal(result.question?.nextQuestion, `Entendí ${R}. ¿Es correcto?`, said);
  }
  const wrong = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, "Es el 15.625.601-4", true, undefined, true);
  assert.match(wrong.question.nextQuestion, /15\.625\.601-4 no valida/);
});

test("«¿Es correcto?» acepta los sí habituales y repetir el mismo RUT", () => {
  for (const yes of ["sí", "Sí.", "sí, está bien", "ya", "dale", "sí, perfecto", "correcto, sí", "sí, ese es", "así es, sí", "sí, sí", "ok", "15.625.601-3", "Sí, 15, 625, 601-3"]) {
    const guard = new LiveRutGuard();
    guard.check("fill_new_patient_form", { rut: R }, 1, "15, 625, 601-3", true, undefined, true);
    const result = guard.check("fill_new_patient_form", { rut: R }, 2, yes, true, undefined, true);
    assert.equal(result.question, undefined, yes);
    assert.equal(result.args.rut, R, yes);
  }
});

test("un no, una corrección o una duda no escriben el RUT", () => {
  const reply = (text) => {
    const guard = new LiveRutGuard();
    guard.check("fill_new_patient_form", { rut: R }, 1, R, true, undefined, true);
    return guard.check("fill_new_patient_form", { rut: R }, 2, text, true, undefined, true);
  };
  assert.match(reply("no").question.nextQuestion, /de nuevo/);
  assert.match(reply("no, es 15.625.601-4").question.nextQuestion, /15\.625\.601-4 no valida/);
  assert.match(reply("sí, pero el verificador es cuatro").question.nextQuestion, /¿El RUT es 15\.625\.601-3\?/);
  assert.match(reply("espera").question.nextQuestion, /¿El RUT es 15\.625\.601-3\?/);
  // Tras la nueva pregunta, un sí sí lo escribe.
  const guard = new LiveRutGuard();
  guard.check("fill_new_patient_form", { rut: R }, 1, R, true, undefined, true);
  guard.check("fill_new_patient_form", { rut: R }, 2, "espera", true, undefined, true);
  assert.equal(guard.check("fill_new_patient_form", { rut: R }, 3, "sí", true, undefined, true).args.rut, R);
});

test("RUT dictado con pausas: se une con las frases anteriores recientes", () => {
  const cases = [
    [["15, 625,"], "601-3"],
    [["quince millones seiscientos veinticinco mil"], "seiscientos uno guion tres"],
    [["Su RUT es 15.625.601"], "guion 3"],
    [["quince,", "seiscientos veinticinco,"], "seiscientos uno, guion tres"],
    [["el RUT", "15.625.601-3"], "ya"],
  ];
  for (const [previous, last] of cases) {
    const result = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 5, last, true, undefined, true, previous);
    assert.equal(result.question?.nextQuestion, `Entendí ${R}. ¿Es correcto?`, last);
  }
  // Unir nunca hace válido lo que no valida, ni recorta cifras para que calce.
  const wrong = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 5, "601-4", true, undefined, true, ["15, 625,"]);
  assert.ok(!/Entendí 15\.625\.601-3/.test(wrong.question.nextQuestion));
  // Esperando el «sí», lo anterior no cuenta: «espera» no confirma el RUT ya leído.
  const guard = new LiveRutGuard();
  guard.check("fill_new_patient_form", { rut: R }, 1, R, true, undefined, true);
  const waiting = guard.check("fill_new_patient_form", { rut: R }, 2, "espera", true, undefined, true, [R]);
  assert.match(waiting.question.nextQuestion, /¿El RUT es 15\.625\.601-3\?/);
});

test("el panel pasa las frases recientes al control del RUT", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /!textTransportRef\.current, previousUtterances\(\)\)/);
  assert.match(panel, /recentUtterancesRef\.current = \[\.\.\.recentUtterancesRef\.current/);
});
