import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appointmentBlockNotices } from "../lib/appointment-block-notice.ts";

const block = (extra = {}) => ({
  id: 1, boxId: null, professionalId: null, day: "2026-12-19",
  start: "00:00", end: "24:00", repeat: "none", until: null,
  reason: "Vacaciones", note: "", ...extra,
});
const candidate = (extra = {}) => ({
  day: "2026-12-19", time: "09:00", minutes: 30, boxId: 1, professionalId: 4, ...extra,
});

test("un día bloqueado se muestra como conflicto de día completo", () => {
  const [notice] = appointmentBlockNotices([block()], candidate());
  assert.equal(notice.overlaps, true);
  assert.equal(notice.allDay, true);
  assert.equal(notice.block.reason, "Vacaciones");
});

test("distingue un bloqueo parcial del horario elegido y respeta límites", () => {
  const lunch = block({ start: "13:00", end: "14:00", reason: "Almuerzo" });
  assert.equal(appointmentBlockNotices([lunch], candidate())[0].overlaps, false);
  assert.equal(appointmentBlockNotices([lunch], candidate({ time: "12:45" }))[0].overlaps, true);
  assert.equal(appointmentBlockNotices([lunch], candidate({ time: "14:00" }))[0].overlaps, false);
});

test("respeta box, profesional, repetición y fechas excluidas", () => {
  const blocks = [
    block({ id: 1, boxId: 2 }),
    block({ id: 2, professionalId: 5 }),
    block({ id: 3, day: "2026-12-12", repeat: "weekly" }),
    block({ id: 4, day: "2026-12-12", repeat: "weekly", excludedDays: ["2026-12-19"] }),
  ];
  assert.deepEqual(appointmentBlockNotices(blocks, candidate()).map(n => n.block.id), [3]);
});

test("avisa también si la cita se cruza con un bloqueo del día siguiente", () => {
  const [notice] = appointmentBlockNotices([block({ day: "2026-12-20", start: "00:00", end: "01:00" })], candidate({ time: "23:50", minutes: 30 }));
  assert.equal(notice.overlaps, true);
  assert.equal(notice.day, "2026-12-20");
});

test("el aviso visible queda junto a los campos de fecha y hora del formulario", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const notice = readFileSync(new URL("../components/appointment-block-notice.tsx", import.meta.url), "utf8");
  const pos = page.indexOf("<AppointmentBlockNotice day=");
  assert.ok(pos > page.indexOf('<Field label="Fecha">', page.indexOf('data-testid="appt-dialog"')));
  assert.ok(pos < page.indexOf("<AppointmentWeekMini", pos));
  assert.match(notice, /role=\{conflict \? "alert" : "status"\}/);
  assert.match(notice, /border-2/);
  assert.match(notice, /Agenda bloqueada/);
});
