import test from "node:test";
import assert from "node:assert/strict";
import { withClinicalD1 } from "./helpers/clinical-d1.mjs";
import { assertPatientLoad, keepKnown, replaceOwned } from "../lib/patient-load.ts";

test("la lectura de una ficha coincide con la carga completa y nunca entrega otra", async () => {
  await withClinicalD1(async ({ get }) => {
    const full = await get(""), one = await get("?paciente=1");
    assert.equal(full.status, 200, JSON.stringify(full.body).slice(0, 200));
    assert.equal(one.status, 200, JSON.stringify(one.body).slice(0, 200));
    assert.equal(full.body.patients.length, 2);
    assert.equal(one.body.onlyPatient, 1);
    assert.equal(full.body.onlyPatient, undefined);
    for (const key of ["notes", "budgets", "payments", "appointments"]) {
      const expected = full.body[key].filter(row => row.patientId === 1);
      assert.ok(expected.length, key);
      assert.deepEqual(one.body[key], expected, key);
    }
    for (const key of ["toothStatuses", "periodontalExams"]) assert.deepEqual(one.body[key], { 1: full.body[key][1] }, key);
    assert.equal(one.body.toothStatuses[1].crowns[16].material, "Zirconio", "la corona deducida de la evolución también coincide");
    const { id, name, allergies, history } = full.body.patients.find(row => row.id === 1), only = one.body.patients;
    assert.equal(only.length, 1);
    assert.deepEqual([only[0].id, only[0].name, only[0].allergies, only[0].history], [id, name, allergies, history]);
    assert.equal(one.body.viewer.budgetCreationScope, full.body.viewer.budgetCreationScope, "el mismo profesional y espacio");

    assert.equal((await get("?paciente=3")).status, 404, "la ficha de otra clínica no se entrega");
    assert.equal((await get("?paciente=99")).status, 404);
    for (const bad of ["", "0", "-1", "1e3", "1,2", "abc", " 1"]) assert.equal((await get("?paciente=" + encodeURIComponent(bad))).status, 400, bad);
    globalThis.__ficha.user.spaceRole = "recepcion";
    const desk = await get("?paciente=1");
    assert.deepEqual([desk.body.notes, desk.body.toothStatuses, desk.body.patients[0].allergies], [[], {}, ""], "recepción sigue sin ver lo clínico");
    globalThis.__ficha.user = null;
    assert.equal((await get("?paciente=1")).status, 401);
  });
});

test("una lectura de otra ficha no sirve para comprobar el guardado", () => {
  assert.doesNotThrow(() => assertPatientLoad({ onlyPatient: 1, patients: [{ id: 1 }] }, 1));
  assert.doesNotThrow(() => assertPatientLoad({ patients: [{ id: 1 }, { id: 2 }] }, 1), "un servidor anterior responde todo");
  assert.throws(() => assertPatientLoad({ onlyPatient: 2, patients: [{ id: 2 }] }, 1));
  assert.throws(() => assertPatientLoad({ onlyPatient: 1, patients: [{ id: 2 }] }, 1));
});

test("actualizar una ficha en pantalla no toca las demás", () => {
  const all = [{ id: 9, patientId: 2, at: 9 }, { id: 5, patientId: 1, at: 5 }, { id: 3, patientId: 2, at: 3 }];
  assert.deepEqual(replaceOwned(all, 1, [{ id: 7, patientId: 1, at: 7 }, { id: 5, patientId: 1, at: 5 }], (a, b) => b.at - a.at).map(row => row.id), [9, 7, 5, 3]);
  assert.deepEqual(replaceOwned(all, 1, [], (a, b) => b.at - a.at).map(row => row.id), [9, 3]);
  assert.deepEqual(keepKnown([{ id: 1, name: "a", address: "x" }, { id: 2, name: "b", address: "y" }], [{ id: 1, name: "c" }]), [{ id: 1, name: "c", address: "x" }]);
});
