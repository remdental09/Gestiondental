import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agendaClosedStatus, attendanceForAgenda } from "../lib/appointment-events.ts";

test("la tarjeta semanal reconoce cancelaciones de ficha y Google enlazado", () => {
  const event = { id: 42, appointmentId: 7 };
  const attendance = attendanceForAgenda([event], { "app:7": "cancelada" });
  assert.equal(agendaClosedStatus(attendance["cal:42"]), "cancelada");
  assert.equal(agendaClosedStatus("reagendada"), "reagendada");
  assert.equal(agendaClosedStatus("confirmada"), null);
  assert.equal(agendaClosedStatus(undefined), null);
});

test("la vista semanal muestra el cierre y omite acciones de cita activa", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const start = page.indexOf("timedAppointments.filter");
  const end = page.indexOf("{onPickDay&&day.key", start);
  assert.ok(start >= 0 && end > start);
  const card = page.slice(start, end);
  assert.match(card, /agendaClosedStatus\(statuses\?\.\[attendanceKey\(event\)\]\)/);
  assert.match(card, /data-testid="agenda-cita-cerrada"/);
  assert.match(card, /!closed&&whatsapp\(event\)/);
  assert.match(card, /onEdit&&!closed&&/);
  assert.match(card, /onMail&&event\.id!==0&&!\["cancelada","reagendada"\]/);
});
