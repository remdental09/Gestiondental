import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { describeIntakeSend, intakeSendOrigin, intakeSendState } from "../lib/intake-sends.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const NOW = "2026-12-01T12:00:00.000Z";
const base = { createdAt: "2026-11-30T10:00:00.000Z", expiresAt: "2026-12-07T10:00:00.000Z", usedAt: null, patientId: null, submittedName: null, sentTo: null, emailStatus: null };

test("estado: esperando mientras el enlace vigente no tiene respuesta", () => {
  assert.equal(intakeSendState(base, NOW), "esperando");
});

test("estado: vencido cuando pasaron los 7 días sin respuesta", () => {
  assert.equal(intakeSendState({ ...base, expiresAt: "2026-11-30T09:00:00.000Z" }, NOW), "vencido");
});

test("estado: recibido cuando el paciente respondió y aún no hay ficha", () => {
  assert.equal(intakeSendState({ ...base, usedAt: "2026-12-01T09:00:00.000Z", submittedName: "Paciente de Prueba Uno" }, NOW), "recibido");
});

test("estado: una respuesta recibida no pasa a vencida aunque el plazo haya terminado", () => {
  const row = { ...base, expiresAt: "2026-11-30T09:00:00.000Z", usedAt: "2026-11-30T08:00:00.000Z", submittedName: "Paciente de Prueba Uno" };
  assert.equal(intakeSendState(row, NOW), "recibido");
});

test("estado: ficha creada cuando el preingreso ya se asoció a un paciente", () => {
  assert.equal(intakeSendState({ ...base, usedAt: "2026-12-01T09:00:00.000Z", submittedName: "Paciente de Prueba Uno", patientId: 7 }, NOW), "ficha");
});

test("origen: correo si hay destinatario, QR si nació ya respondido, enlace en el resto", () => {
  assert.equal(intakeSendOrigin({ ...base, sentTo: "paciente@ejemplo.cl" }), "correo");
  assert.equal(intakeSendOrigin({ ...base, usedAt: base.createdAt }), "qr");
  assert.equal(intakeSendOrigin(base), "enlace");
});

test("listado: no expone RUT, teléfono ni fecha de nacimiento y normaliza el estado del correo", () => {
  const row = { ...base, sentTo: "paciente@ejemplo.cl", emailStatus: "sent", submittedRut: "11.111.111-1", submittedPhone: "+56912345678", submittedBirthDate: "1990-01-01" };
  const described = describeIntakeSend(row, 3, NOW);
  assert.deepEqual(Object.keys(described).sort(), ["createdAt", "emailStatus", "expiresAt", "id", "name", "origin", "receivedAt", "sentTo", "state"]);
  assert.equal(described.emailStatus, "sent");
  assert.equal(describeIntakeSend({ ...row, emailStatus: "otro" }, 3, NOW).emailStatus, null);
});

test("enlace: guarda a qué correo se envió y cómo salió el mensaje", () => {
  const route = source("app/api/ingreso-paciente/enlace/route.ts");
  assert.match(route, /sentTo: recipient \? recipient\.toLowerCase\(\) : null/);
  assert.match(route, /set\(\{ emailStatus \}\)/);
});

test("envíos: la consulta es solo del espacio del usuario, requiere sesión y no pide datos sensibles", () => {
  const route = source("app/api/ingreso-paciente/envios/route.ts");
  assert.match(route, /getChatGPTUser/);
  assert.match(route, /eq\(patientIntakeLinks\.ownerId, user\.userId\)/);
  assert.doesNotMatch(route, /submittedRut|submittedPhone|submittedBirthDate|submittedEmail/);
});

test("menú Preingreso: «Listado de envíos» abre el diálogo", () => {
  assert.match(source("components/patient-toolbar.tsx"), /onSelect=\{onSends\}[^>]*patient-intake-sends-open[\s\S]*Listado de envíos/);
  const page = source("app/page.tsx");
  assert.match(page, /onSends=\{\(\)=>setPatientIntakeSendsOpen\(true\)\}/);
  assert.match(page, /<PatientIntakeSendsDialog open=\{patientIntakeSendsOpen\}/);
});

test("migración 0039: agrega las dos columnas nuevas sin reescribir migraciones aplicadas", () => {
  assert.match(source("drizzle/0039_intake_sent_to.sql"), /ADD `sent_to` text[\s\S]*ADD `email_status` text/);
  assert.match(source("drizzle/meta/_journal.json"), /0039_intake_sent_to/);
  const schema = source("db/schema.ts");
  assert.match(schema, /sentTo: text\("sent_to"\)/);
  assert.match(schema, /emailStatus: text\("email_status"\)/);
});

test("contador de Preingreso: se revisa solo cada minuto y al volver a la pestaña, con una ruta liviana", () => {
  const route = source("app/api/ingreso-paciente/pendientes/route.ts");
  assert.match(route, /eq\(patientIntakeLinks\.ownerId, user\.userId\)/);
  assert.match(route, /isNull\(patientIntakeLinks\.patientId\)/);
  const page = source("app/page.tsx");
  assert.match(page, /fetch\("\/api\/ingreso-paciente\/pendientes"/);
  assert.match(page, /window\.setInterval\(\(\)=>void check\(\),60_000\)/);
  assert.match(page, /addEventListener\("visibilitychange",check\)/);
  assert.match(page, /spaceRole==="asistente"\)return;\s*let live=true/);
});

test("roles: recepción puede leer el listado y los pendientes; la asistente no", async () => {
  const { apiDenied } = await import("../lib/role-policy.ts");
  for (const path of ["/api/ingreso-paciente/pendientes", "/api/ingreso-paciente/envios"]) {
    assert.equal(apiDenied("recepcion", "GET", path), null);
    assert.ok(apiDenied("asistente", "GET", path));
  }
});

test("contador de Preingreso: la carga inicial de la página también lo llena", () => {
  const page = source("app/page.tsx");
  const initial = page.slice(page.indexOf("const refresh=async()=>{"), page.indexOf("}catch(e){if(active)setLoadError("));
  assert.match(initial, /setPendingPatientIntakes\(data\.pendingPatientIntakes\?\?\[\]\)/);
});
