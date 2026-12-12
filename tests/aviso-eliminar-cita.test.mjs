import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { citaFichaPorBorrar, eventoPorBorrar } from "../lib/borrar-cita.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("la advertencia dice de quién es la cita y cuándo, en hora de Chile", () => {
  const timed = eventoPorBorrar({ title: "Paciente Ficticio", startAt: "2026-12-14T21:00:00.000Z" });
  assert.deepEqual(timed, { who: "Paciente Ficticio", when: "lunes 14 de diciembre a las 18:00" });
  assert.equal(eventoPorBorrar({ title: "Congreso", startAt: "2026-12-14T00:00:00.000Z", allDay: true }).when, "lunes 14 de diciembre");
  assert.deepEqual(citaFichaPorBorrar({ day: "14-12-2026", time: "17:00", reason: "Control" }, "Paciente Ficticio"),
    { who: "Paciente Ficticio", when: "lunes 14 de diciembre a las 17:00", detail: "Control" });
});

test("eliminar desde la agenda o desde la ficha solo borra tras «Sí, eliminar»", () => {
  const page = source("app/page.tsx");
  assert.match(page, /const deleteAgendaEvent=\(event:CalendarEvent\)=>setPendingDelete\(/);
  assert.match(page, /const deleteFichaAppointment=\(appointment:Appointment\)=>setPendingDelete\(/);
  assert.match(page, /<DeleteAppointmentDialog target=\{pendingDelete\}/);
  // Fuera del cuadro de «paciente»: dentro de él, la advertencia no se abre desde la agenda.
  const form=page.indexOf('<Dialog open={modal!==null&&modal!=="note"');
  assert.ok(form>0 && page.indexOf("<DeleteAppointmentDialog") < form);
  assert.match(source("components/delete-appointment-dialog.tsx"), /No, conservar[\s\S]*Sí, eliminar/);
});
