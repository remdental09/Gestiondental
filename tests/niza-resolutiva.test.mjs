import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askVoiceConfirmation, orderIsEnough, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { voiceLayerRules } from "../lib/niza-rules.ts";

const move = { appointmentId: 5, patientId: 7, fullName: "Ana Prueba", day: "2027-01-05", time: "10:00" };
test("con la orden completa se hace de inmediato", () => {
  assert.equal(orderIsEnough("move_app_appointment", move), true);
  assert.equal(orderIsEnough("move_agenda_event", { agendaRef: "cal:3", day: "2027-01-04", time: "10:00", newDay: "2027-01-05", newTime: "11:00" }), true);
  assert.equal(orderIsEnough("update_patient_contact", { patientId: 7, email: "demo@example.invalid" }), true);
  assert.equal(orderIsEnough("create_appointment", { patientId: 7, day: "2027-01-05", time: "10:00", minutes: 30, reason: "control" }), true);
});
test("si falta un dato o cambia la identidad, no; tras el «sí» a un cruce no hay segunda pregunta", () => {
  assert.equal(orderIsEnough("move_app_appointment", { ...move, time: undefined }), false);
  assert.equal(orderIsEnough("move_app_appointment", { ...move, appointmentId: undefined }), false);
  assert.equal(orderIsEnough("move_app_appointment", { ...move, acceptOverlap: true }), true);
  assert.equal(orderIsEnough("update_patient_contact", { patientId: 7, phone: "+56911111111", rut: "11111111-1" }), false);
  assert.equal(orderIsEnough("update_patient_contact", { patientId: 7 }), false);
});
test("lo clínico y lo que no se deshace conserva su «sí»", () => {
  for (const name of ["set_tooth_status", "set_tooth_surface", "mark_teeth", "save_clinical_review", "cancel_app_appointment", "cancel_agenda_event", "remove_agenda_block", "register_budget_payment", "remove_existing_evolution"])
    assert.equal(orderIsEnough(name, { ...move, agendaRef: "cal:3", newDay: "2027-01-05", newTime: "11:00" }), false, name);
});
test("una respuesta escrita con calma sigue valiendo; no indefinidamente", () => {
  const args = { appointmentId: 5 };
  const ask = askVoiceConfirmation("cancel_app_appointment", args, "¿Cancelo?", 0);
  assert.equal(takeVoiceConfirmation("cancel_app_appointment", { ...args, confirmationId: ask.confirmationId }, 9 * 60_000), true);
  const late = askVoiceConfirmation("cancel_app_appointment", args, "¿Cancelo?", 0);
  assert.equal(takeVoiceConfirmation("cancel_app_appointment", { ...args, confirmationId: late.confirmationId }, 11 * 60_000), false);
});
test("la regla llega a la voz, a los motores y al chat", () => {
  for (const engine of ["clinico", "gestion", "todos"]) assert.match(nizaInstructions(engine, {}, "hoy"), /La orden del profesional ya es la autorización/, engine);
  assert.match(voiceLayerRules(), /Sé resolutiva: con la orden actúa/);
  assert.match(readFileSync(new URL("../app/api/niza/chat/route.ts", import.meta.url), "utf8"), /Sé resolutiva: con la orden actúa/);
});
