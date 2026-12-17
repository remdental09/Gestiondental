import test from "node:test";
import assert from "node:assert/strict";
import { DURATIONS, SLOT_MINUTES, cardBox, clockAt, durationLabel, durationOptions, isAppointmentMinutes, checkSchedule } from "../lib/agenda-box.ts";
import { timeAtOffset } from "../lib/appointment-week.ts";

// 17-dic-2026: el módulo estándar de la agenda pasa a 10 minutos para todos (antes 15).
test("se puede agendar una cita de 10 minutos y las antiguas de 15 o 45 siguen valiendo", () => {
  assert.equal(SLOT_MINUTES, 10);
  for (const ok of [10, 15, 20, 30, 45, 75, 240]) assert.ok(isAppointmentMinutes(ok), String(ok));
  for (const bad of [5, 12, 0, 245, 10.5, "x", null]) assert.ok(!isAppointmentMinutes(bad), String(bad));
  assert.equal(DURATIONS[0], 10);
  assert.ok(DURATIONS.includes(15) && DURATIONS.includes(45) && DURATIONS.includes(240));
  assert.ok(durationOptions(75).includes(75), "una cita de 75 min no pierde su duración al abrirla");
  assert.equal(durationLabel(10), "10 min");
  assert.equal(durationLabel(75), "1 h 15 min");
});

test("la grilla del día va en filas de 10 minutos", () => {
  const from = 8 * 60, row = 20;
  assert.deepEqual(cardBox("08:10", 10, from, row), { top: 20, height: 20 });
  assert.deepEqual(cardBox("08:15", 15, from, row), { top: 30, height: 30 });
  assert.equal(clockAt(25, from, row), "08:10");
  assert.equal(timeAtOffset(3, 18, 8, 20), "08:10");
});

test("un horario de box acepta cupos de 10 minutos", () => {
  const result = checkSchedule({ weekdays: [1], start: "09:00", end: "13:00", blockMinutes: 10 });
  assert.equal(result.ok && result.blockMinutes, 10);
});
