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
    assert.equal(result.question, undefined, said);
    assert.equal(result.args.rut, R, said);
  }
  const wrong = new LiveRutGuard().check("fill_new_patient_form", { rut: "15.625.601-4" }, 1, "Es el 15.625.601-4", true, undefined, true);
  assert.match(wrong.question.nextQuestion, /15\.625\.601-4 no valida/);
});

test("si lo que Niza entendió es lo que dijo el profesional, se escribe en el acto, sin importar cómo lo dijo", () => {
  for (const said of ["15, 625, 601-3", "15.625.601-3", "quince millones seiscientos veinticinco mil seiscientos uno guion tres", "15 millones 625.601-3"]) {
    const result = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, said, true, undefined, true);
    assert.equal(result.question, undefined, said);
    assert.equal(result.args.rut, R, said);
  }
});

test("si Niza entendió otro RUT válido que el dictado, no se escribe: se pregunta", () => {
  const other = "11.111.111-1";
  const guard = new LiveRutGuard();
  const result = guard.check("fill_new_patient_form", { rut: other }, 1, "15, 625, 601-3", true, undefined, true);
  assert.match(result.question.nextQuestion, /15\.625\.601-3.*¿Es correcto\?/);
  assert.equal(guard.check("fill_new_patient_form", { rut: other }, 2, "sí", true, undefined, true).args.rut, R);
});

test("un verificador que no calza nunca se escribe ni se corrige", () => {
  const result = new LiveRutGuard().check("fill_new_patient_form", { rut: "15.625.601-4" }, 1, "15, 625, 601-4", true, undefined, true);
  assert.match(result.question.nextQuestion, /no valida/);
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
    assert.equal(result.question, undefined, last);
    assert.equal(result.args.rut, R, last);
  }
  // Unir nunca hace válido lo que no valida, ni recorta cifras para que calce.
  const wrong = new LiveRutGuard().check("fill_new_patient_form", { rut: "15.625.601-4" }, 5, "601-4", true, undefined, true, ["15, 625,"]);
  assert.ok(!/Entendí 15\.625\.601-3/.test(wrong.question.nextQuestion));
});

test("el panel pasa las frases recientes al control del RUT", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /!textTransportRef\.current, previousUtterances\(\)\)/);
  assert.match(panel, /recentUtterancesRef\.current = \[\.\.\.recentUtterancesRef\.current/);
});

test("si la transcripción no alcanza a llegar, vale el RUT que Niza repitió (si valida)", () => {
  const check = (rut, text, previous = []) => new LiveRutGuard().check("fill_new_patient_form", { rut }, 1, text, false, undefined, true, previous);
  // Antes: «No llegó el RUT completo» aunque Niza lo hubiera repetido bien.
  for (const [text, previous] of [["", []], ["15, 625,", []], ["guion tres", ["quince millones seiscientos veinticinco mil seiscientos uno"]], ["15.625.601-3", []]]) {
    const result = check(R, text, previous);
    assert.equal(result.question, undefined, text);
    assert.equal(result.args.rut, R, text);
  }
  // Niza entendió otro número que lo transcrito: se pregunta.
  assert.match(check("11.111.111-1", "15.625.601-3").question.nextQuestion, /15\.625\.601-3.*¿Es correcto\?/);
  // Lo que Niza repitió no valida: nunca se escribe.
  assert.ok(check("15.625.601-4", "").question);
});

test("lo que Niza repitió se escribe si el número transcrito es el mismo, aunque venga en una forma rara", () => {
  for (const text of ["15 625 6013", "15,6256013", "uno cinco seis dos cinco seis cero uno tres"]) {
    const result = new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, text, true, undefined, true);
    assert.equal(result.args.rut, R, text);
    assert.equal(result.question, undefined, text);
  }
  // Otro número distinto de lo dicho: no se escribe.
  assert.ok(new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, "15 635 6013", true, undefined, true).question);
  assert.ok(new LiveRutGuard().check("fill_new_patient_form", { rut: R }, 1, "12.345.678", true, undefined, true).question);
});

test("cifras sueltas mezcladas con pares y «raya», como se dicta un celular", () => {
  const cases = [
    ["ocho, once, catorce, sesenta y seis, raya ocho", "8.111.466-8"],
    ["Ocho, uno, uno, uno, cuatro, seis, seis, raya 8", "8.111.466-8"],
    ["ocho, uno, uno, uno, cuatro, sesenta y seis, raya, ocho.", "8.111.466-8"],
    ["8, 1, 1, 1, 4, 66, raya 8", "8.111.466-8"],
    ["uno, dos, tres, cuatro, cinco, seis, setenta y ocho, raya cinco", "12.345.678-5"],
    ["doce, treinta y cuatro, cincuenta y seis, setenta y ocho, raya 5", "12.345.678-5"],
  ];
  for (const [said, rut] of cases) {
    assert.deepEqual(spokenRut(said), { status: "ok", rut }, said);
    // Niza puede pasar lo oído tal cual, en palabras, o ya en cifras: en ambos casos se escribe.
    for (const proposal of [said, rut]) {
      const result = new LiveRutGuard().check("fill_new_patient_form", { rut: proposal }, 1, said, true, undefined, true);
      assert.equal(result.question, undefined, `${said} / ${proposal}`);
      assert.equal(result.args.rut, rut, `${said} / ${proposal}`);
    }
  }
  // Un par mal oído cambia el número y el verificador ya no calza: no se escribe.
  assert.equal(spokenRut("ocho, once, catorce, sesenta y siete, raya ocho").status, "invalid");
  // Sin raya, la última cifra puede ser el verificador: vale lo que Niza repitió si son las mismas cifras.
  const noDash = new LiveRutGuard().check("fill_new_patient_form", { rut: "8.111.466-8" }, 1, "ocho, once, catorce, sesenta y seis, ocho", true, undefined, true);
  assert.equal(noDash.args.rut, "8.111.466-8");
  assert.equal(noDash.question, undefined);
});

test("un verificador dicho que no calza no se cambia por un RUT más corto con las mismas cifras", () => {
  const result = new LiveRutGuard().check("fill_new_patient_form", { rut: "8.111.466-8" }, 1, "81.114.668-5", true, undefined, true);
  assert.ok(result.question);
});

test("Niza envía el RUT en cifras sueltas (cuerpo seguido, guion y verificador) y la app lo lee", () => {
  for (const [sent, rut] of [["8111466-8", "8.111.466-8"], ["12345678-5", "12.345.678-5"], ["10000013-K", "10.000.013-K"], ["10000013K", "10.000.013-K"], ["10000013-k", "10.000.013-K"]]) {
    assert.deepEqual(spokenRut(sent), { status: "ok", rut }, sent);
    for (const said of [rut, rut.replace("-", " raya "), sent]) {
      const result = new LiveRutGuard().check("fill_new_patient_form", { rut: sent }, 1, said, true, undefined, true);
      assert.equal(result.question, undefined, `${sent} / ${said}`);
      assert.equal(result.args.rut, rut, `${sent} / ${said}`);
    }
  }
  const instructions = readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8");
  assert.match(instructions, /Envía el RUT en rut como cifras sueltas/);
  assert.doesNotMatch(instructions, /Pasa lo oído literalmente en rut/);
  const tool = readFileSync(new URL("../lib/live-patient-intake.ts", import.meta.url), "utf8");
  assert.match(tool, /conviértelo a cifras sueltas seguidas/);
});
