import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cleanEventRepeat, cleanReminderInput, nextEventDay, reminderState, reminderSummary, rollRepeatingReminder } from "../lib/reminders.ts";
import { parseSpokenReminder } from "../lib/reminder-dictation.ts";
import { LIVE_REMINDER_INSTRUCTION, liveReminderFunctions, reminderBody } from "../lib/live-reminders.ts";

// Recordatorios de la vida personal del profesional (Luis, 17-dic-2026): sin ficha, y eventos que se repiten.
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const today = "2026-12-17"; // jueves

test("lo que se dice del evento que se repite se entiende", () => {
  assert.equal(cleanEventRepeat("año"), "año");
  assert.equal(cleanEventRepeat("cada año"), "año");
  assert.equal(cleanEventRepeat("anual"), "año");
  assert.equal(cleanEventRepeat("mensual"), "mes");
  assert.equal(cleanEventRepeat("semana"), "semana");
  assert.equal(cleanEventRepeat("no"), "");
  assert.equal(cleanEventRepeat(undefined), "");
});

test("siguiente fecha: semana, mes (fin de mes) y año (29 de febrero)", () => {
  assert.equal(nextEventDay("2026-12-17", "semana"), "2026-12-24");
  assert.equal(nextEventDay("2026-12-05", "mes"), "2027-01-05");
  assert.equal(nextEventDay("2027-01-31", "mes"), "2027-02-28");
  assert.equal(nextEventDay("2028-02-29", "año"), "2029-02-28");
  assert.equal(nextEventDay("2026-03-03", "año"), "2027-03-03");
  // Con el ancla, el 31 vuelve después de pasar por febrero, y el 29-feb vuelve en año bisiesto.
  assert.equal(nextEventDay("2027-02-28", "mes", 31), "2027-03-31");
  assert.equal(nextEventDay("2031-02-28", "año", 29), "2032-02-29");
});

test("un evento mensual del 31 no se corre al 28 para siempre (rodando varias veces)", () => {
  let item = { eventDay: "2027-01-31", eventRepeat: "mes", eventAnchor: 31, time: "09:00", remindDays: 0 };
  const days = [];
  for (const now of ["2027-02-01T15:00:00Z", "2027-03-01T15:00:00Z", "2027-04-01T15:00:00Z"]) {
    item = { ...item, ...rollRepeatingReminder(item, new Date(now)) };
    days.push(item.eventDay);
  }
  assert.deepEqual(days, ["2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.match(source("drizzle/0070_reminder_event_repeat.sql"), /ADD COLUMN event_repeat[\s\S]*ADD COLUMN event_anchor/);
});

test("pasado su día, el cumpleaños vuelve a quedar pendiente para el año siguiente, aunque se haya marcado hecho", () => {
  const birthday = { eventDay: "2026-03-03", eventRepeat: "año", time: "09:00", remindDays: 1 };
  const now = new Date("2026-12-17T15:00:00Z");
  const rolled = rollRepeatingReminder(birthday, now);
  assert.deepEqual(rolled, { eventDay: "2027-03-03", nextAt: "2027-03-02T12:00:00.000Z" });
  // Mientras no pasa el día no se mueve; uno que no se repite tampoco.
  assert.equal(rollRepeatingReminder({ ...birthday, eventDay: "2026-12-17" }, now), null);
  assert.equal(rollRepeatingReminder({ ...birthday, eventRepeat: "" }, now), null);
  // Reunión semanal olvidada por meses: llega a la próxima, no a una pasada.
  assert.equal(rollRepeatingReminder({ eventDay: "2026-06-01", eventRepeat: "semana", time: "09:00", remindDays: 0 }, now).eventDay, "2026-12-21");
  assert.equal(reminderState({ ...rolled, doneAt: null }, now), "programado");
});

test("el resumen dice que se repite y no dice «ya no quedan avisos»", () => {
  const summary = reminderSummary({ eventDay: "2027-03-03", time: "09:00", remindDays: 1, repeatEvery: 0, nextAt: null, doneAt: null, eventRepeat: "año" });
  assert.match(summary, /Se repite cada año/);
  assert.doesNotMatch(summary, /Ya no quedan avisos/);
});

test("el panel guarda la repetición; al editar sin decirla se conserva (undefined)", () => {
  assert.equal(cleanReminderInput({ text: "Pagar el arriendo", eventDay: "2027-01-05", eventRepeat: "mes" }).input.eventRepeat, "mes");
  assert.equal("eventRepeat" in cleanReminderInput({ text: "Pagar el arriendo", eventDay: "2027-01-05" }).input, false);
  assert.equal(cleanReminderInput({ text: "Comprar pan", note: true, eventRepeat: "mes" }).input.eventRepeat, "");
  assert.match(source("app/reminders-db.ts"), /input\.eventRepeat \?\? current\.eventRepeat/);
});

test("dictado: cada año, todos los meses, cada lunes y cumpleaños", () => {
  assert.equal(parseSpokenReminder("Recuérdame pagar el arriendo el 5 de enero, todos los meses", today).eventRepeat, "mes");
  const weekly = parseSpokenReminder("Recuérdame la reunión del colegio cada lunes a las ocho", today);
  assert.deepEqual([weekly.eventRepeat, weekly.eventDay, weekly.time], ["semana", "2026-12-21", "08:00"]);
  assert.doesNotMatch(weekly.text, /cada|lunes/i);
  const birthday = parseSpokenReminder("Recuérdame el cumpleaños de mi mamá el 3 de marzo", today);
  assert.deepEqual([birthday.eventRepeat, birthday.eventDay], ["año", "2027-03-03"]);
  assert.equal(parseSpokenReminder("Recuérdame revisar los insumos el 18 de diciembre", today).eventRepeat, null);
});

test("Niza: un cumpleaños que ya pasó este año va al próximo en vez de rechazarse; sin paciente", () => {
  const { body, problem } = reminderBody({ text: "Cumpleaños de mi señora", eventDate: "1 de diciembre", repeatEvent: "año", daysBefore: 1 }, today);
  assert.equal(problem, "");
  assert.deepEqual([body.eventDay, body.eventRepeat, body.patientId, body.patientName], ["2027-12-01", "año", null, ""]);
  // Lo que no se repite y ya pasó sigue preguntando el día.
  assert.match(reminderBody({ text: "Llamar al contador", eventDate: "1 de diciembre" }, today).problem, /ya pasó/);
});

test("Niza sabe que los recordatorios personales son de su ámbito y no busca pacientes", () => {
  const create = liveReminderFunctions.find(fn => fn.name === "create_reminder");
  assert.deepEqual(create.parameters.properties.repeatEvent.enum, ["no", "semana", "mes", "año"]);
  assert.match(create.description, /vida personal/);
  assert.match(LIVE_REMINDER_INSTRUCTION, /vida personal/);
  assert.match(LIVE_REMINDER_INSTRUCTION, /no llames find_patient/);
  assert.match(source("app/api/live/session/route.ts"), /recordatorios y notas del profesional, tanto de trabajo como de su vida personal/);
});
