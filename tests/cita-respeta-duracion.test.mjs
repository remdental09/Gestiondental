import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("agendar una cita de un paciente envía la duración elegida y el servidor la guarda y la manda a Google", () => {
  const page = read("app/page.tsx");
  assert.match(page, /action:"addAppointment",patientId:newAppt\.patientId,day:newAppt\.day,time:newAppt\.time,minutes:newAppt\.minutes/);
  const route = read("app/api/clinical/route.ts");
  const add = route.slice(route.indexOf('action === "addAppointment"'), route.indexOf('action === "addPayment"'));
  assert.match(add, /isAppointmentMinutes\(rawMinutes\)/);
  // La duración y el box ahora se guardan en una sola sentencia, protegida contra bloqueos concurrentes.
  assert.match(add, /INSERT INTO appointments \(owner_id, patient_id, day, time, reason, created_at, minutes, box_id, professional_id, professional\) SELECT/);
  assert.match(add, /WHERE \$\{guard\.sql\} RETURNING id/);
  assert.match(add, /\.bind\(ownerId, patientId, day, time, reason, now\(\), minutes, boxRow\?\.id \?\? null, professional\?\.id \?\? null, professional\?\.name \?\? null, \.\.\.guard\.params\)/);
  assert.doesNotMatch(add, /UPDATE appointments SET minutes = \?/);
  assert.match(add, /pushAppointmentToGoogle\(ownerId, \{ id: a\.id, day, time, reason, \.\.\.\(minutes \? \{ minutes \} : \{\}\)/);
});
