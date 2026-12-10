import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PATIENT_DELETE_STEPS, PATIENT_ROW_DELETE_SQL } from "../lib/delete-patient.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("eliminar paciente: primero cuotas, luego historial, y al final los datos propios", () => {
  const tables = PATIENT_DELETE_STEPS.map((step) => step.table);
  assert.ok(tables.indexOf("payment_schedule_allocations") < tables.indexOf("payments"));
  assert.ok(tables.indexOf("payment_schedules") < tables.indexOf("payments"));
  assert.ok(tables.includes("patient_profiles") && tables.includes("patient_addresses"));
  assert.ok(tables.indexOf("evolutions") < tables.indexOf("patient_profiles"));
  for (const step of PATIENT_DELETE_STEPS) assert.match(step.sql, /owner_id = \?1/, step.table);
  assert.match(PATIENT_ROW_DELETE_SQL, /owner_id = \?1 AND id = \?2/);
});

test("eliminar paciente: solo titular o administrador, con nombre exacto", () => {
  const route = read("app/api/pacientes/eliminar/route.ts");
  assert.match(route, /canManageTeam\(spaceRoleOf\(user\)\)/);
  assert.match(route, /confirmName\.trim\(\) !== patient\.name\.trim\(\)/);
  assert.match(route, /eq\(patients\.ownerId, user\.userId\)/);
});

test("eliminar paciente: el basurero del buscador abre una ventana de confirmación con el nombre", () => {
  const search = read("components/patient-search.tsx");
  assert.match(search, /patient-search-delete-/);
  assert.match(search, /Eliminar a \$\{patient\.name\}/);
  const dialog = read("components/delete-patient-dialog.tsx");
  assert.match(dialog, /Vas a eliminar un paciente/);
  assert.match(dialog, /No, conservar/);
  const page = read("app/page.tsx");
  assert.match(page, /onDelete=\{spaceRole==="titular"\|\|spaceRole==="admin"\?askDeletePatient:undefined\}/);
  assert.match(page, /\/api\/pacientes\/eliminar/);
});

test("profesión u ocupación: caja libre en la ficha y Niza la pregunta", async () => {
  const { normalizeProfile, emptyProfile } = await import("../lib/patient-profile.ts");
  assert.equal(normalizeProfile({ occupation: "  Profesora   de básica " }).occupation, "Profesora de básica");
  assert.equal(emptyProfile().occupation, "");
  assert.match(read("components/patient-profile-fields.tsx"), /patient-occupation/);
  assert.match(read("app/page.tsx"), /changeProfile\(\{occupation:f\.occupation\}\)/);
});
