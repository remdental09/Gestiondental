import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { MobileClinicalScope } from "../lib/mobile-clinical.ts";
import { SELECT_ENGINE, patientSearchAlongside } from "../lib/niza-engines.ts";
import * as guide from "../lib/niza-order-guide.ts";
import { lastVisit, visitForDictation } from "../lib/niza-last-visit.ts";

// Ejecutar la decisión que arma la búsqueda en el panel, sin dar por supuesta
// la marca mobileIdentified. Una coincidencia general también dice matchCount=1.
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
const decision = panel.match(/const clinicalLookup = [^;]+;/)[0];
const order = "Quiero hacer una nueva evolución de Alba Ejemplo que corresponde a su última cita, que también fue la primera";
const patient = { id: 42, name: "Alba Ejemplo", evolutionCount: 0, latestEvolutionDate: null };
function clinical(text, { previous = [], engine, communication = null, latest = text, current = true } = {}) {
  return runInNewContext(decision + " clinicalLookup", {
    ...guide, SELECT_ENGINE, clinicalVoice: true, searchingPatient: true, item: { name: engine ? SELECT_ENGINE : "find_patient" },
    callArgs: { engine }, appointmentCommunicationRef: { current: communication },
    turnAtCall: text, turnIsCurrent: () => current, utteranceRef: { current: latest }, previousUtterances: () => previous,
  });
}

async function search(text, options = {}) {
  const mobileClinical = clinical(text, options);
  const read = async () => ({
    matchCount: 1, matches: [patient], foundInApp: true, needsClarification: false,
    ...(mobileClinical ? { mobileIdentified: "name" } : {}),
  });
  const result = options.engine ? await patientSearchAlongside(patient.name, read) : await read();
  const session = new MobileClinicalScope();
  session.found(result, 1);
  return session;
}

for (const engine of ["clinico", undefined]) {
  test(engine ? "regresion-evolucion-busqueda-con-motor" : "regresion-evolucion-busqueda-directa", async () => {
    const session = await search(order, { engine });
    const opened = session.resolve("open_patient_record", { patientId: 42 }, 1, 7);
    assert.equal(opened.problem, undefined);
    session.arrived(42, 2, patient.name);
    for (const name of ["get_patient_record", "list_patient_evolutions"]) {
      const result = session.resolve(name, {}, 2, 42);
      assert.equal(result.problem, undefined);
      assert.equal(result.args.patientId, 42);
    }
    const visit = { patientId: 42, day: "2026-12-18", time: "10:00", status: "atendida", cancelled: 0 };
    const date = lastVisit([visit, { ...visit, patientId: 7, day: "2026-12-22" }], 42, new Set(), "2026-12-25T15:00:00Z");
    const args = session.resolve("structure_clinical_evolution", { patientId: 42 }, 2, 42).args;
    assert.equal(args.fullName, patient.name);
    assert.equal(visitForDictation({ patientId: 42, ...date, evolutionIds: [] }, args.patientId).clinicalDate, visit.day);
    assert.equal(args.evolutionId, undefined);
  });
}
test("regresion-evolucion-en-dos-turnos", () => {
  assert.equal(clinical("Corresponde a su última cita", { previous: ["Quiero hacer una nueva evolución"] }), true);
  assert.equal(clinical("Consulta la agenda para la última cita", { latest: "Consulta la agenda y dicta la evolución de la última cita" }), true);
  assert.equal(clinical("Consulta la agenda para la última cita", { latest: order, current: false }), false);
});
test("regresion-evolucion-con-referencia-a-la-cita", () => {
  for (const text of ["Dicta la evolución de su única cita", "Haz una evolución de la cita de ayer",
    "Busca en agenda y dicta la evolución del último control", "Evoluciona la primera cita de Alba Ejemplo"])
    assert.equal(clinical(text), true, text);
});
test("las consultas administrativas mantienen su búsqueda habitual", () => {
  for (const text of ["Reagenda su última cita", "Cancela la cita", "Consulta la agenda", "Prepara el presupuesto",
    "Abonos y pagos", "Agenda una cita para revisar la evolución", "Emite una receta", "Lee la radiografía"])
    assert.equal(clinical(text), false, text);
  assert.equal(clinical("Busca a Alba Ejemplo", { engine: "gestion" }), false);
  assert.equal(clinical(order, { communication: "email" }), false);
  assert.equal(clinical("Evoluciona a Alba Ejemplo"), true);
});
test("una coincidencia general, ambigua, de otro paciente o vencida no habilita la ficha", async () => {
  const session = await search("Reagenda su última cita");
  assert.ok(session.resolve("open_patient_record", { patientId: 42 }, 1).problem);
  const verified = { mobileIdentified: "name", matchCount: 1, matches: [patient] };
  session.found(verified, 1);
  for (const tool of ["open_patient_record", "get_patient_record", "list_patient_evolutions", "structure_clinical_evolution", "save_clinical_review"])
    assert.ok(session.resolve(tool, { patientId: 7 }, 1, 7).problem);
  assert.ok(session.resolve("open_patient_record", { patientId: 42 }, 2).problem);
  session.found(verified, 2);
  session.found({ ...verified, matchCount: 2, needsClarification: true }, 2);
  assert.ok(session.resolve("structure_clinical_evolution", { patientId: 42 }, 2, 42).problem);
});
test("regresion-diagnostico-identidad", async () => {
  const session = await search("Consulta la agenda");
  assert.equal(session.resolve("open_patient_record", { patientId: 42 }, 1).recordSignal, "record_identity");
  session.found({ mobileIdentified: "name", matchCount: 1, matches: [patient] }, 1);
  assert.equal(session.resolve("open_patient_record", { patientId: 42 }, 2).recordSignal, "record_changed");
});
