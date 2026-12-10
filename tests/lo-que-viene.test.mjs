import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { lastNoteFor, prepLine, prepReminderText, upcomingPrep, upcomingWindow } from "../lib/upcoming-prep.ts";
import { chileInstant } from "../lib/reminders.ts";
import { runLiveReminder, liveReminderNames } from "../lib/live-reminders.ts";
import { setUpcomingProvider } from "../lib/upcoming-bridge.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
// Pacientes y evoluciones ficticios.
const patients = [{ id: 1, name: "Ana Prueba Soto" }, { id: 2, name: "Juan Pérez Rojas" }, { id: 3, name: "Marta Ejemplo Díaz" }];
const now = new Date(chileInstant("2026-12-10", "20:00"));
const at = (day, time) => chileInstant(day, time).toISOString();
const event = (id, day, time, title, patientId = null) => ({ id, title, startAt: at(day, time), endAt: at(day, "23:00"), status: "confirmed", allDay: false, patientId });
const note = (id, patientId, clinicalDate, body, extra = {}) => ({ id, patientId, clinicalDate, body, ...extra });

test("la última atención dice qué viene: toma de impresión → probable entrega de corona", () => {
  const notes = [note(1, 1, "2026-11-20", "Control sin hallazgos."), note(2, 1, "2026-12-03", "Preparación de la 1.6. Toma de impresión para corona. Se cita en una semana.")];
  const items = upcomingPrep({ events: [event(10, "2026-12-11", "10:00", "Ana Prueba", 1)], patients, notes, now });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "corona");
  assert.equal(items[0].from, "evolucion");
  assert.match(items[0].because, /Última atención 3 dic: «.*impresión para corona/i);
  assert.equal(items[0].patientName, "Ana Prueba Soto");
  assert.match(prepLine(items[0], now), /^mañana 10:00, Ana Prueba Soto: probable: corona/);
  assert.equal(prepReminderText(items[0]), "Probable: corona o trabajo de laboratorio de Ana Prueba Soto: confirmar que llegó el trabajo del laboratorio. " + items[0].because);
});

test("la cita sola también lo dice (cirugía, provisorio, prótesis removible)", () => {
  const events = [event(11, "2026-12-11", "09:00", "Cirugía tercer molar Juan Pérez", 2), event(12, "2026-12-12", "15:00", "Entrega prótesis removible", 3), event(13, "2026-12-12", "16:00", "Instalación de provisorio")];
  const items = upcomingPrep({ events, patients, notes: [], now });
  assert.deepEqual(items.map(item => [item.kind, item.from]), [["cirugia", "cita"], ["protesis", "cita"], ["provisorio", "cita"]]);
  assert.ok(items[0].checklist.some(step => /insumos/i.test(step)));
});

test("no inventa: sin etapa clara pide revisar la evolución; sin datos o fuera de rango no aparece", () => {
  const notes = [note(3, 1, "2026-12-01", "Paciente refiere dolor al frío. Se indica control."), note(4, 2, "2026-12-02", "Impresión para corona 1.6.", { status: "anulada" })];
  const events = [event(20, "2026-12-11", "10:00", "Ana Prueba", 1), event(21, "2026-12-11", "11:00", "Juan Pérez", 2), event(22, "2026-12-17", "10:00", "Cirugía de Marta Ejemplo Díaz", 3), event(23, "2026-12-09", "10:00", "Cirugía pasada", 3), { ...event(24, "2026-12-11", "12:00", "Cirugía cancelada"), status: "cancelled" }];
  const items = upcomingPrep({ events, patients, notes, now });
  assert.deepEqual(items.map(item => [item.eventId, !!item.review]), [[20, true]]);
  assert.deepEqual(items[0].checklist, []);
  assert.equal(prepReminderText(items[0]), "Revisar la última evolución de Ana Prueba Soto: revisar la última evolución");
});

test("la última evolución es la más reciente vigente y anterior a la cita", () => {
  const notes = [note(1, 1, "2026-12-01", "uno"), note(2, 1, "2026-12-05", "dos"), note(3, 1, "2026-12-08", "tres", { status: "anulada" }), note(4, 1, "2026-12-20", "futura")];
  assert.equal(lastNoteFor(notes, 1, "2026-12-11").id, 2);
  assert.equal(lastNoteFor(notes, 1, "2026-11-01"), null);
  assert.equal(lastNoteFor(notes, 9, "2026-12-11"), null);
});

test("Niza responde «¿qué tengo que preparar?» desde la tarjeta y avisa si aún no cargó", async () => {
  assert.ok(liveReminderNames.has("list_upcoming_prep"));
  setUpcomingProvider(null);
  assert.equal((await runLiveReminder("list_upcoming_prep", {}, async () => ({ ok: true, data: {} }), "2026-12-10", now)).done, false);
  const items = upcomingPrep({ events: [event(10, "2026-12-11", "10:00", "Ana Prueba", 1)], patients, notes: [note(2, 1, "2026-12-03", "Toma de impresión para corona.")], now });
  setUpcomingProvider(() => items);
  const result = await runLiveReminder("list_upcoming_prep", {}, async () => ({ ok: true, data: {} }), "2026-12-10", now);
  setUpcomingProvider(null);
  assert.equal(result.count, 1);
  assert.match(result.upcoming[0].because, /Última atención/);
  assert.ok(result.upcoming[0].checklist.length > 0);
});

test("la tarjeta está en Inicio entre Buscar paciente y Recordatorios, y crea el recordatorio una sola vez", () => {
  const page = source("app/page.tsx");
  assert.ok(page.indexOf("<PatientSearch home ") < page.indexOf("<UpcomingPrep ") && page.indexOf("<UpcomingPrep ") < page.indexOf("<RemindersPanel "));
  const ui = source("components/upcoming-prep.tsx");
  assert.match(ui, /!made\.has\(item\.key\)/);
  assert.match(ui, /saveAuto/);
  assert.match(ui, /!item\.review && item\.patientId/);
});

import { readFileSync as _rf } from "node:fs";
test("Lo que viene abre la ventana amarilla sola al crear el aviso", () => {
  const src = _rf(new URL("../components/upcoming-prep.tsx", import.meta.url), "utf8");
  assert.match(src, /showNow\(made\.id\)/);
  assert.match(src, /Reintentar/);
});

test("la ventana empieza mañana: lo de hoy ya pasó y no aparece", () => {
  const items = upcomingPrep({ events: [event(30, "2026-12-10", "17:00", "Implante Ana Prueba", 1), event(31, "2026-12-11", "10:00", "Implante Juan Pérez", 2)], patients, notes: [], now });
  assert.deepEqual(items.map(item => item.eventId), [31]);
});

test("ventana de 3 días de trabajo: salta fines de semana vacíos y cuenta los que tienen citas", () => {
  // Jueves 10: mañana viernes, sin agenda el fin de semana → vie, lun, mar.
  assert.deepEqual(upcomingWindow("2026-12-10", []), { start: "2026-12-11", end: "2026-12-15" });
  // Con citas el sábado, el sábado cuenta → vie, sáb, lun.
  assert.deepEqual(upcomingWindow("2026-12-10", ["2026-12-12"]), { start: "2026-12-11", end: "2026-12-14" });
  assert.deepEqual(upcomingWindow("2026-12-07", []), { start: "2026-12-08", end: "2026-12-10" });
});

test("no deduce cirugía ni implante de algo ya hecho: «control de implante» o «se realizó extracción» no bastan", () => {
  const notes = [note(40, 1, "2026-11-25", "Control de implante P30. Sin hallazgos."), note(41, 2, "2026-12-02", "Se realiza extracción del 3.8 sin complicaciones. Control en una semana.")];
  const events = [event(50, "2026-12-14", "10:00", "Ana Prueba", 1), event(51, "2026-12-14", "11:00", "Juan Pérez", 2)];
  const items = upcomingPrep({ events, patients, notes, now });
  assert.deepEqual(items.filter(item => !item.review).map(item => item.kind), []);
});

test("sí deduce cirugía cuando la evolución deja algo por hacer", () => {
  const notes = [note(42, 1, "2026-12-02", "Se programa extracción del 3.8 para la próxima sesión.")];
  const items = upcomingPrep({ events: [event(52, "2026-12-14", "10:00", "Ana Prueba", 1)], patients, notes, now });
  assert.deepEqual(items.map(item => item.kind), ["cirugia"]);
});

test("sin base explícita no propone cirugía: negaciones, lejanía y menciones sueltas", () => {
  const notes = [
    note(60, 1, "2026-12-02", "Paciente sin indicación de extracción. Se programa control en un mes."),
    note(61, 2, "2026-12-02", "Se realizó extracción del 3.8. Se agenda control con radiografía y limpieza general del resto de la boca para el mes siguiente."),
    note(62, 3, "2026-12-02", "Antecedente de cirugía de cordal en 2019. Planificada profilaxis."),
  ];
  const events = [event(70, "2026-12-14", "10:00", "Ana Prueba", 1), event(71, "2026-12-14", "11:00", "Juan Pérez", 2), event(72, "2026-12-14", "12:00", "Marta Ejemplo", 3)];
  const items = upcomingPrep({ events, patients, notes, now });
  assert.deepEqual(items.filter(item => !item.review).map(item => item.kind), []);
  assert.ok(items.every(item => item.review));
});

test("una negación ajena al plan no lo borra: «se programa segunda fase de implante, paciente sin alergias»", () => {
  const notes = [note(80, 1, "2026-12-02", "Se programa segunda fase de implante, paciente sin alergias.")];
  const items = upcomingPrep({ events: [event(90, "2026-12-14", "10:00", "Ana Prueba", 1)], patients, notes, now });
  assert.deepEqual(items.map(item => item.kind), ["implante"]);
});
