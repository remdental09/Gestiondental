import test from "node:test";
import assert from "node:assert/strict";
import { appointmentConflictMessage, isFutureChileAppointment } from "../lib/appointment-booking.ts";

test("rechaza horas pasadas y fechas imposibles según America/Santiago", () => {
  const now = new Date("2026-12-07T15:00:00.000Z"); // 12:00 en Santiago
  assert.equal(isFutureChileAppointment("2026-12-07", "12:00", now), false);
  assert.equal(isFutureChileAppointment("2026-12-07", "12:01", now), true);
  assert.equal(isFutureChileAppointment("2026-12-08", "08:30", now), true);
  assert.equal(isFutureChileAppointment("2026-02-30", "08:30", now), false);
  assert.equal(isFutureChileAppointment("2026-12-07", "24:00", now), false);
});

test("permite repetir motivo a otra hora e impide los cruces de horario, box o profesional", () => {
  const row = { id: 2, patient_id: 7, time: "08:30", minutes: 60, box_id: 1, professional_id: 3, reason: "Pieza 3" };
  // Mismo paciente y motivo: a otra hora se agenda; a la misma hora, no.
  assert.equal(appointmentConflictMessage({ patientId: 7, day: "2099-11-20", time: "20:30", reason: "Pieza 3" }, [row]), null);
  assert.match(appointmentConflictMessage({ patientId: 7, day: "2099-11-20", time: "08:30", reason: "Pieza 3" }, [row]) ?? "", /en ese horario/);
  // Lo que la app agenda sola (controles pendientes) sigue sin repetir el motivo ese día.
  assert.match(appointmentConflictMessage({ patientId: 7, day: "2099-11-20", time: "20:30", reason: "Pieza 3", oncePerDay: true }, [row]) ?? "", /mismo motivo/);
  assert.match(appointmentConflictMessage({ patientId: 8, day: "2099-11-20", time: "09:00", minutes: 30, reason: "Control", boxId: 1 }, [row]) ?? "", /box/);
  assert.match(appointmentConflictMessage({ patientId: 8, day: "2099-11-20", time: "09:00", minutes: 30, reason: "Control", professionalId: 3 }, [row]) ?? "", /profesional/);
  assert.equal(appointmentConflictMessage({ patientId: 8, day: "2099-11-20", time: "09:30", minutes: 30, reason: "Control", boxId: 2, professionalId: 4 }, [row]), null);
});

test("sobrecupo ordenado: box y profesional pueden repetirse, el mismo paciente nunca", () => {
  const row = { id: 1, patient_id: 7, time: "09:00", minutes: 60, box_id: 1, professional_id: 3, reason: "Control" };
  assert.equal(appointmentConflictMessage({ patientId: 8, day: "2099-11-20", time: "09:00", minutes: 30, reason: "Control", boxId: 1, professionalId: 3, allowOverlap: true }, [row]), null);
  assert.match(appointmentConflictMessage({ patientId: 7, day: "2099-11-20", time: "09:00", minutes: 30, reason: "Control", allowOverlap: true }, [row]) ?? "", /en ese horario/);
});
