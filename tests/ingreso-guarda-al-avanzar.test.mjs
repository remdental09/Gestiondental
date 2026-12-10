import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { namesMatch } from "../lib/live-patient-intake.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("ingreso por voz: reconoce a la misma persona sin tildes ni mayúsculas", () => {
  assert.equal(namesMatch("ANA PEREZ GUZMAN", "Ana Pérez"), true);
  assert.equal(namesMatch("Ana Prueba", "Ana Pérez Prueba"), true);
  assert.equal(namesMatch("Ana Prueba", "Ana Prueba"), true);
  assert.equal(namesMatch("Ana Prueba", "Carla Soto"), false);
  assert.equal(namesMatch("", "Ana"), false);
});

test("ingreso por voz: la ficha se crea con nombre y apellido y cada dato se guarda al instante", () => {
  const page = read("app/page.tsx");
  assert.match(page, /liveIntakeRef=useRef/);
  assert.match(page, /if\(!saveNow&&validatePatientDraft\(draft\)\.valid&&!savingRef\.current\)/);
  assert.match(page, /action:"updatePatient",patientId:currentPatient\.id/);
  assert.match(read("app/api/clinical/route.ts"), /reasonText \? \{ reason: reasonText \}/);
});

test("ficha: sin nombre social, identificador tributario, otros teléfonos ni dirección 2", () => {
  const fields = read("components/patient-profile-fields.tsx");
  for (const gone of ["Nombre social", "Identificador tributario", "Dirección 2", "Teléfono oficina", "ContactExtras"]) assert.doesNotMatch(fields, new RegExp(gone), gone);
  assert.match(fields, /patient-occupation/);
  assert.doesNotMatch(read("app/page.tsx"), /ContactExtras/);
});

test("ingreso por voz: correcciones de la revisión (nombre completo, otra persona, profesión)", () => {
  const page = read("app/page.tsx");
  assert.match(page, /!intake\.differentPerson&&\(/);
  assert.match(page, /payload\.name=f\.name\.trim\(\)/);
  assert.match(page, /const occupationNow=profileRef\.current\.occupation;/);
  assert.match(page, /occupation:occupationNow,name:created\.name/);
});
