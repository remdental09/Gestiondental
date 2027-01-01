// Teléfono dictado a Niza con la técnica del RUT (Luis, 21-dic-2026). Números inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareLivePatientIntake, spokenPhone } from "../lib/live-patient-intake.ts";
import { LivePhoneGuard } from "../lib/live-phone-guard.ts";

const P = "+56911223344";
const intake = (guard, phone, turn, said, previous = []) => guard.check("fill_new_patient_form", { name: "Ana Prueba", phone }, turn, said, undefined, previous);

test("el teléfono se lee en todas las formas en que se dicta", () => {
  for (const said of ["9 1122 3344", "911223344", "9, 1, 1, 2, 2, 3, 3, 4, 4", "911-223-344", "nueve, once, veintidós, treinta y tres, cuarenta y cuatro",
    "nueve once veintidós treinta y tres cuarenta y cuatro", "nueve, mil ciento veintidós, tres mil trescientos cuarenta y cuatro",
    "nueve mil ciento veintidós, tres mil trescientos cuarenta y cuatro", "nueve doble uno doble dos doble tres doble cuatro",
    "09 1122 3344", "+56 9 1122 3344", "más cincuenta y seis nueve once veintidós treinta y tres cuarenta y cuatro", "+56 09 1122 3344", "0056 9 1122 3344"])
    assert.deepEqual(spokenPhone(said), { phone: P }, said);
  assert.deepEqual(spokenPhone("22 345 6789"), { phone: "+56223456789" }, "fijo");
  assert.deepEqual(spokenPhone("+54 9 11 2233 4455"), { phone: "+5491122334455" }, "extranjero");
});

test("nunca completa ni recorta cifras, y dice cuántas faltan", () => {
  assert.match(spokenPhone("9 1122 33").problem, /faltan 2 cifras/);
  assert.match(spokenPhone("+56 911223").problem, /faltan 3 cifras/, "antes se aceptaba incompleto");
  assert.match(spokenPhone("9 1122 3344 5").problem, /sobra 1 cifra /);
  assert.match(spokenPhone("156256013").problem, /empieza con 9/);
  assert.ok("problem" in spokenPhone("no sé"));
});

test("lo que Niza repite se escribe en el acto, llegue o no la transcripción", () => {
  for (const said of ["", "nueve once", "nueve, once, veintidós, treinta y tres, cuarenta y cuatro", "Ya, es el 9 1122 3344.", "Ana Prueba, RUT 11.111.111-1, teléfono 9 1122 3344", "sí"]) {
    const result = intake(new LivePhoneGuard(), "9 1122 3344", 1, said);
    assert.equal(result.question, undefined, said);
    assert.equal(result.args.phone, P, said);
  }
});

test("dictado con pausas: une las frases recientes solo si forman un celular", () => {
  assert.equal(intake(new LivePhoneGuard(), "33 44", 3, "treinta y tres cuarenta y cuatro", ["su celular es nueve once", "veintidós"]).args.phone, P);
  // El RUT o la fecha dichos antes no se mezclan con el teléfono.
  for (const before of ["11.111.111-1", "9 111 111 guion 1", "9 de noviembre de 1980", "su RUT es 9 1122"])
    assert.equal(intake(new LivePhoneGuard(), "3344", 2, "33 44", [before]).args.phone, "3344", before);
});

test("si la transcripción es claramente otro número se pregunta una sola vez", () => {
  const guard = new LivePhoneGuard();
  assert.match(intake(guard, "9 5566 7788", 1, "9 1122 3344").question.nextQuestion, /9 1122 3344\. ¿Es correcto\?/);
  assert.equal(intake(guard, "9 5566 7788", 2, "sí, correcto").args.phone, P);

  // Si dice que no, y vuelve a transcribirse mal, vale lo que Niza repite: no queda en un ciclo.
  const loop = new LivePhoneGuard();
  intake(loop, "9 5566 7788", 1, "9 1122 3344");
  assert.match(intake(loop, "9 5566 7788", 2, "no").question.nextQuestion, /de nuevo/);
  assert.equal(intake(loop, "9 5566 7788", 3, "9 1122 3344").args.phone, "+56955667788");
});

test("un RUT dicho en la misma frase no se confunde con el teléfono", () => {
  const result = intake(new LivePhoneGuard(), "9 1122 3344", 1, "22.123.456 7");
  assert.equal(result.question, undefined);
  assert.equal(result.args.phone, P);
});

test("ficha existente: normaliza lo dictado y pregunta si falta algo", () => {
  const contact = (phone, said) => new LivePhoneGuard().check("update_patient_contact", { patientId: 7, phone }, 1, said);
  assert.equal(contact("nueve once veintidós treinta y tres cuarenta y cuatro", "").args.phone, P);
  assert.match(contact("9 1122", "9 1122").question.nextQuestion, /faltan 4 cifras/);
  assert.equal(contact("", "sí").question, undefined, "borrar el teléfono no se bloquea");
  const other = new LivePhoneGuard().check("find_patient", { query: "911223344" }, 1, "911223344");
  assert.deepEqual(other.args, { query: "911223344" });
});

test("ingreso incompleto: se conservan los demás datos y se pregunta solo el teléfono", () => {
  const { args, question } = intake(new LivePhoneGuard(), "9 1122", 1, "9 1122");
  assert.equal(question, undefined);
  const result = prepareLivePatientIntake(args, "2026-12-21");
  assert.equal(result.fields.name, "Ana Prueba");
  assert.equal(result.fields.phone, undefined);
  assert.match(result.problems[0].message, /faltan 4 cifras/);
});

test("el panel aplica el control antes de ejecutar y lo limpia al reiniciar", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /callArgs = phoneCheck\.args/);
  assert.match(panel, /rutCheck\.question\?\?phoneCheck\.question/);
  assert.match(panel, /phoneGuard\.current\.clear\(\)/);
});
