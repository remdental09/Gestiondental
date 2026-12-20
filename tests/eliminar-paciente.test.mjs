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
  for (const step of PATIENT_DELETE_STEPS) assert.match(step.sql, /(owner_id|space_id) = \?1/, step.table);
  assert.match(PATIENT_ROW_DELETE_SQL, /owner_id = \?1 AND id = \?2/);
});

test("eliminar paciente: solo titular o administrador, con nombre exacto", () => {
  const route = read("app/api/pacientes/eliminar/route.ts");
  assert.match(route, /canManageTeam\(spaceRoleOf\(user\)\)/);
  assert.match(route, /confirmName\.trim\(\) !== patient\.name\.trim\(\)/);
  assert.match(route, /eq\(patients\.ownerId, user\.userId\)/);
});

test("eliminar paciente: el basurero está en la lista de Pacientes, no en los buscadores, y abre una confirmación con el nombre", () => {
  const search = read("components/patient-search.tsx");
  assert.doesNotMatch(search, /Trash2|onDelete|patient-search-delete/);
  const dialog = read("components/delete-patient-dialog.tsx");
  assert.match(dialog, /Vas a eliminar un paciente/);
  assert.match(dialog, /No, conservar/);
  const page = read("app/page.tsx");
  assert.match(page, /data-testid=\{`patient-list-delete-\$\{p\.id\}`\}/);
  assert.match(page, /\(spaceRole==="titular"\|\|spaceRole==="admin"\)&&<button type="button" onClick=\{\(\)=>askDeletePatient\(p\.id\)\}/);
  assert.doesNotMatch(page, /onDelete=\{spaceRole==="titular"/);
  assert.match(page, /\/api\/pacientes\/eliminar/);
});

test("profesión u ocupación: caja libre en la ficha y Niza la pregunta", async () => {
  const { normalizeProfile, emptyProfile } = await import("../lib/patient-profile.ts");
  assert.equal(normalizeProfile({ occupation: "  Profesora   de básica " }).occupation, "Profesora de básica");
  assert.equal(emptyProfile().occupation, "");
  assert.match(read("components/patient-profile-fields.tsx"), /patient-occupation/);
  const { liveProfilePatch } = await import("../lib/live-patient-profile.ts");
  assert.deepEqual(liveProfilePatch({occupation:"Profesora"}), {occupation:"Profesora"});
  const page = read("app/page.tsx");
  assert.match(page, /const extras=liveProfilePatch\(f\)/);
  assert.match(page, /changeProfile\(extras\)/);
});

test("Niza usa la voz original de GPT Live, sin instrucciones de acento ni estilo agregadas", () => {
  const session = (read("app/api/live/session/route.ts") + read("lib/niza-instructions.ts"));
  assert.doesNotMatch(session, /live-voice-style|NIZA_SPANISH_STYLE|acento chileno|pronunciaci/i);
  assert.match(session, /español neutro[^.]*sin chilenismos/);
  assert.match(session, /voice: "marin"/);
});

test("eliminar paciente: todo en una transacción, cancela Google antes y avisa de restos", () => {
  const route = read("app/api/pacientes/eliminar/route.ts");
  assert.match(route, /DB!\.batch\(statements\)/);
  assert.match(route, /cancelLinkedAppointmentInGoogle/);
  assert.match(route, /leftoverObjects/);
  assert.match(read("app/patient-address-db.ts"), /SELECT unit FROM patient_addresses LIMIT 1/);
});
