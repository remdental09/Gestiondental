import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareLivePatientIntake, newPatientGuide, settleProfileMisses } from "../lib/live-patient-intake.ts";
import { normalizeLiveProfileValue, spokenOccupation } from "../lib/live-patient-profile.ts";
import { inferGenderFromName } from "../lib/gender-from-name.ts";
import { MARITAL_STATUS } from "../lib/patient-profile.ts";

// Ingreso por voz (21-dic-2026): ficha rápida, género por nombre evidente, estado civil y profesión. Datos ficticios.
const TODAY = "2026-12-21";

test("estado civil: todos los de Chile, en femenino y masculino", () => {
  const said = {
    "Soltero/a": ["soltero", "soltera", "es soltera", "solterita"],
    "Casado/a": ["casado", "casada", "está casada"],
    "Viudo/a": ["viudo", "viuda", "Viuda", "es viuda", "quedó viuda", "enviudó", "viuda, no tiene pareja", "viuda o algo así", "widowed"],
    "Divorciado/a": ["divorciado", "divorciada", "se divorció"],
    "Separado/a": ["separado", "separada", "separada de hecho"],
    "Conviviente civil": ["conviviente civil", "conviviente", "tiene acuerdo de unión civil", "AUC"],
  };
  for (const [option, phrases] of Object.entries(said)) {
    assert.ok(MARITAL_STATUS.includes(option), option);
    for (const phrase of phrases) assert.equal(normalizeLiveProfileValue("maritalStatus", phrase), option, phrase);
  }
  // Duda, negación del mismo estado o dos estados distintos: se pregunta.
  for (const phrase of ["no sé si es viuda", "no es casada", "viuda o casada", "nunca ha estado casada", "no ha sido casada", "no creo que sea viuda", "creo que es viuda"]) assert.equal(normalizeLiveProfileValue("maritalStatus", phrase), null, phrase);
});

test("viuda dictada no deja la caja en blanco ni se salta", () => {
  const misses = {};
  for (let i = 0; i < 2; i++) {
    const { intake, autoSkipped } = settleProfileMisses(prepareLivePatientIntake({ maritalStatus: "viuda" }, TODAY), misses);
    assert.equal(intake.fields.maritalStatus, "Viudo/a");
    assert.deepEqual(autoSkipped, []);
  }
  // El modelo a veces nombra la caja en español: igual se escribe.
  assert.equal(prepareLivePatientIntake({ estadoCivil: "viuda" }, TODAY).fields.maritalStatus, "Viudo/a");
});

test("profesión: cualquier oficio, nunca se rechaza; se quita el relleno hablado", () => {
  for (const [said, kept] of [["profesora", "profesora"], ["dueña de casa", "dueña de casa"], ["es jubilado", "jubilado"], ["trabaja como gasfíter", "gasfíter"],
    ["su profesión es ingeniera comercial", "ingeniera comercial"], ["no trabaja", "no trabaja"], ["Temporero agrícola", "Temporero agrícola"], ["influencer", "influencer"], ["profesional independiente", "profesional independiente"], ["profesional de la salud", "profesional de la salud"], ["oficinista", "oficinista"], ["trabajador social", "trabajador social"], ["estudiante", "estudiante"], ["universitario", "universitario"]]) {
    const intake = prepareLivePatientIntake({ occupation: said }, TODAY);
    assert.equal(intake.fields.occupation, kept, said);
    assert.deepEqual(intake.problems, []);
  }
  for (const key of ["profesion", "profession", "oficio", "ocupacion"]) assert.equal(prepareLivePatientIntake({ [key]: "carpintero" }, TODAY).fields.occupation, "carpintero", key);
  assert.ok(spokenOccupation("x".repeat(200)).length <= 80);
  assert.equal(normalizeLiveProfileValue("nationality", "es chilena"), "Chileno/a");
});

test("género: nombres evidentes se completan; raros o ambiguos se preguntan", () => {
  for (const name of ["Edelmira Prueba", "María José Prueba", "Ana Prueba", "Rosario Prueba", "Trinidad Prueba", "Edelmira Prueba"]) assert.equal(inferGenderFromName(name), "Femenino", name);
  for (const name of ["Juan Prueba", "José María Prueba", "Bautista Prueba", "Luca Prueba", "Rigoberto Prueba", "Luis Prueba"]) assert.equal(inferGenderFromName(name), "Masculino", name);
  for (const name of ["Ariel Prueba", "Alex Prueba", "Cruz Prueba", "Kai Prueba", "Yhoan Prueba", "Noa Prueba"]) assert.equal(inferGenderFromName(name), null, name);
  assert.equal(prepareLivePatientIntake({ name: "Edelmira Prueba" }, TODAY).inferredGender, "Femenino");
  // Lo que dice el profesional manda.
  const said = prepareLivePatientIntake({ name: "Edelmira Prueba", gender: "masculino" }, TODAY);
  assert.equal(said.fields.gender, "Masculino");
  assert.equal(said.inferredGender, undefined);
  assert.equal(prepareLivePatientIntake({ name: "Ariel Prueba" }, TODAY).inferredGender, undefined);
  // Con el género ya puesto, la guía no lo pregunta.
  const guide = newPatientGuide({ name: "Edelmira Prueba", rut: "11.111.111-1", phone: "+56911111111", birthDate: "1950-01-01", gender: "Femenino" });
  assert.equal(guide.asking, "maritalStatus");
});

test("ficha rápida: con nombre y apellido se crea y no pregunta nada más", () => {
  const intake = prepareLivePatientIntake({ name: "Edelmira Prueba", quick: true }, TODAY);
  assert.equal(intake.quick, true);
  const quick = newPatientGuide({ name: "Edelmira Prueba" }, [], true);
  assert.equal(quick.nextQuestion, undefined);
  assert.ok(quick.remaining.includes("RUT o pasaporte"));
  // Sin apellido aún se pregunta el apellido; sin ficha rápida sigue el ingreso guiado.
  assert.equal(newPatientGuide({ name: "Edelmira" }, [], true).asking, "name");
  assert.equal(newPatientGuide({ name: "Edelmira Prueba" }).asking, "rut");
});

test("la pantalla aplica ficha rápida y el género deducido sin pisar uno ya guardado", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /if\(intake\.quick\)newPatientQuickRef\.current=true/);
  assert.match(page, /intake\.inferredGender&&!String\(currentPatient\.profile\?\.gender\?\?""\)\.trim\(\)/);
  assert.match(page, /intake\.inferredGender&&!profileRef\.current\.gender/);
  assert.equal((page.match(/newPatientSkippedRef\.current,newPatientQuickRef\.current\)/g) ?? []).length, 4);
});
