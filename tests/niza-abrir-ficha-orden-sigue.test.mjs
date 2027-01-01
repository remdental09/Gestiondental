import test from "node:test";
import assert from "node:assert/strict";
import { searchStands } from "../lib/niza-order-hold.ts";
import { MobileClinicalScope } from "../lib/mobile-clinical.ts";

const mark = { turn: 3, text: "abre la ficha de Alba Ejemplo", withdrawals: 0, scope: 1, at: 0 };
const stands = (turn, text, scope = 1) => searchStands(mark, { heard: [{ turn: 3, text: mark.text }, { turn, text }], scope });

test("seguir hablando no descarta la búsqueda; negar, corregir u otra ficha sí", () => {
  for (const text of ["y evoluciona la pieza 22", "agrega un sondaje de seis", "gracias", "en la 16 cambia la corona", "de la última cita", "y no tiene dolor", "la pieza 22 no sangra"]) assert.equal(stands(4, text), true, text);
  for (const text of ["No", "no, espera", "espera", "perdón, Juana", "digo, Juana Ejemplo", "es otra paciente", "la otra ficha", "me equivoqué", "esa no", "por favor no abras esa ficha", "Niza, por favor, no", "ya gracias no la abras", "oye esa ficha no la busques", "déjalo", "olvídalo"]) assert.equal(stands(4, text), false, text);
  assert.equal(stands(3, mark.text + " no, espera"), false, "también si se pega a la misma frase");
  assert.equal(stands(4, "gracias", 2), false, "cambió la ficha en pantalla");
});

test("la ficha hallada mientras se seguía hablando exige su identificador exacto", () => {
  const found = { mobileIdentified: "name", matchCount: 1, matches: [{ id: 42, name: "Alba Ejemplo" }] };
  const scope = new MobileClinicalScope();
  assert.equal(scope.found(found, 1, true), 42);
  assert.equal(scope.resolve("open_patient_record", {}, 1).recordSignal, "record_identity");
  assert.ok(scope.resolve("open_patient_record", { patientId: 43 }, 1).problem);
  assert.ok(scope.resolve("mark_teeth", { patientId: 42, fullName: "Juana Ejemplo" }, 1).problem, "el nombre también debe coincidir");
  assert.equal(scope.resolve("open_patient_record", { patientId: 42 }, 1).problem, undefined);
  scope.arrived(42, 2, "Alba Ejemplo");
  assert.equal(scope.resolve("list_patient_evolutions", {}, 2).args.patientId, 42, "ya comprobada en pantalla, vale como siempre");
  assert.equal(scope.resolve("list_patient_evolutions", { patientId: 42 }, 3).recordSignal, "record_changed", "un cambio ajeno sigue frenando");
  // Varias fichas o una sin verificar no quedan identificadas aunque la orden siga.
  for (const patch of [{ matchCount: 2, matches: [{ id: 1, name: "A" }, { id: 2, name: "B" }] }, { mobileIdentified: undefined }, { needsClarification: true }])
    assert.equal(new MobileClinicalScope().found({ ...found, ...patch }, 1, true), undefined);
});
