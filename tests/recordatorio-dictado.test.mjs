import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseSpokenReminder } from "../lib/reminder-dictation.ts";
import { reminderBody } from "../lib/live-reminders.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const today = "2026-12-10"; // jueves

test("dictar el recordatorio entero separa texto, día, días antes y frecuencia", () => {
  assert.deepEqual(parseSpokenReminder("Recuérdame 3 días antes que revise los insumos para la cirugía de Ana Prueba el 18 de diciembre, cada día", today),
    { text: "Revise los insumos para la cirugía de Ana Prueba", eventDay: "2026-12-18", remindDays: 3, repeatEvery: 1, time: null, eventRepeat: null });
  assert.deepEqual(parseSpokenReminder("avísame tres días antes que tengo que entregar la corona el viernes cada 2 horas", today),
    { text: "Tengo que entregar la corona", eventDay: "2026-12-11", remindDays: 3, repeatEvery: -2, time: null, eventRepeat: null });
});

test("mañana, hora dicha, día de la semana y lo que no se dijo queda en null", () => {
  assert.deepEqual(parseSpokenReminder("Recuérdame que llame al laboratorio mañana a las diez", today), { text: "Llame al laboratorio", eventDay: "2026-12-11", remindDays: null, repeatEvery: null, time: "10:00", eventRepeat: null });
  assert.equal(parseSpokenReminder("Recuérdame el miércoles que revise la anestesia de Juan Pérez", today).eventDay, "2026-12-16");
  assert.deepEqual(parseSpokenReminder("revisar insumos", today), { text: "Revisar insumos", eventDay: null, remindDays: null, repeatEvery: null, time: null, eventRepeat: null });
  assert.equal(parseSpokenReminder("", today).text, "");
});

test("Niza que pasa la frase entera en text también queda bien separada, sin pisar lo que ya mandó", () => {
  const { body } = reminderBody({ text: "Recuérdame 3 días antes que revise los insumos de la cirugía de Ana Prueba el 18 de diciembre" }, today);
  assert.deepEqual([body.text, body.eventDay, body.remindDays, body.repeatEvery], ["Revise los insumos de la cirugía de Ana Prueba", "2026-12-18", 3, 0]);
  const explicit = reminderBody({ text: "Revisar insumos el 18 de diciembre", eventDate: "20 de diciembre", daysBefore: 1 }, today).body;
  assert.deepEqual([explicit.eventDay, explicit.remindDays], ["2026-12-20", 1]);
});

test("el formulario usa el motor de dictado de SpeakDent", () => {
  const ui = source("components/reminders.tsx");
  assert.match(ui, /createAudioTranscription/);
  assert.match(ui, /parseSpokenReminder\(value, today\)/);
  assert.match(ui, /data-testid="reminder-dictate"/);
});
