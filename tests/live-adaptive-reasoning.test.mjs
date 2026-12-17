import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AdaptiveReasoning, adaptiveConfig, isAmbiguous, nextReasoning, reasoningRetryOutput, requiredReasoning, toolKind } from "../lib/live-adaptive-reasoning.ts";
import { operationPhase } from "../lib/live-orchestrator.ts";

const ok = value => JSON.stringify(value);

test("leer y navegar se clasifican aparte; lo desconocido cuenta como escritura", () => {
  assert.equal(toolKind("list_agenda"), "read");
  assert.equal(toolKind("open_patient_record"), "navigate");
  assert.equal(toolKind("mark_teeth"), "clinical");
  assert.equal(toolKind("create_appointment"), "write");
  assert.equal(toolKind("press_button"), "write");
  assert.equal(toolKind("funcion_nueva"), "write");
});

test("solo leer y navegar se pueden ejecutar con el nivel bajo", () => {
  assert.equal(requiredReasoning("find_patient", "medium"), "low");
  assert.equal(requiredReasoning("show_app", "medium"), "low");
  assert.equal(requiredReasoning("create_appointment", "medium"), "medium");
  assert.equal(requiredReasoning("save_clinical_review", "medium"), "medium");
  assert.equal(requiredReasoning("cancel_app_appointment", "high"), "high");
});

test("tras una lectura clara piensa rápido; ante ambigüedad o trabajo clínico, con calma", () => {
  assert.equal(nextReasoning("list_agenda", ok({ found: true, events: [] }), "medium"), "low");
  assert.equal(nextReasoning("open_patient_record", ok({ shown: true }), "medium"), "low");
  // Varias fichas con el mismo nombre: hay que preguntar bien cuál.
  assert.equal(nextReasoning("find_patient", ok({ foundInApp: true, matchCount: 2, needsClarification: true, matches: [{}, {}] }), "medium"), "high");
  assert.equal(nextReasoning("find_patient", ok({ foundInApp: false, matchCount: 0, matches: [], didYouMean: [{ id: 1 }] }), "medium"), "high");
  assert.equal(nextReasoning("find_patient", ok({ foundInApp: true, matchCount: 1, matches: [{}] }), "medium"), "low");
  // Evolución dictada: lo clínico lo hizo el motor; Niza resume y pregunta con el nivel base (más fluida). Solo una ambigüedad sube.
  assert.equal(nextReasoning("structure_clinical_evolution", ok({ prepared: true }), "medium"), "medium");
  assert.equal(nextReasoning("structure_clinical_evolution", ok({ prepared: true, needsClarification: true }), "medium"), "high");
  assert.equal(nextReasoning("create_appointment", ok({ needsVoiceConfirmation: true }), "medium"), "medium");
  assert.equal(nextReasoning("fill_form", ok({ askTarget: true }), "medium"), "high");
});

test("una lectura que falla o no se entiende vuelve al nivel base", () => {
  assert.equal(nextReasoning("list_agenda", ok({ error: "sin conexión" }), "medium"), "medium");
  assert.equal(nextReasoning("list_agenda", "texto suelto", "medium"), "medium");
});

test("el nivel base configurado manda: nunca se rebaja una escritura a medium si Luis eligió high", () => {
  assert.equal(nextReasoning("create_appointment", ok({ saved: true }), "high"), "high");
  assert.equal(nextReasoning("list_agenda", ok({ found: true }), "low"), "low");
});

test("isAmbiguous no confunde una búsqueda exacta con una dudosa", () => {
  assert.equal(isAmbiguous(null), false);
  assert.equal(isAmbiguous({ matchCount: 1, matches: [{}], didYouMean: [] }), false);
  assert.equal(isAmbiguous({ ambiguous: true }), true);
});

test("la configuración solo se activa con niveles de la política y se puede apagar", () => {
  assert.deepEqual(adaptiveConfig("medium"), { baseline: "medium", adaptive: true });
  assert.deepEqual(adaptiveConfig("medium", "0"), { baseline: "medium", adaptive: false });
  assert.equal(adaptiveConfig(undefined), null); // gpt-4.1-mini de respaldo: sin razonamiento
  assert.equal(adaptiveConfig("xhigh"), null);
});

test("la llamada devuelta para pensarla de nuevo no cuenta como fallo ni pide datos", () => {
  const value = JSON.parse(reasoningRetryOutput());
  assert.equal(value.executed, false);
  assert.equal(operationPhase(value), "observed");
});

function channel() {
  const sent = [];
  return { sent, send: event => { sent.push(event); return true; } };
}

test("el nivel solo cambia cuando OpenAI lo confirma; al bajar se asume bajado desde el envío", async () => {
  const c = channel();
  const r = new AdaptiveReasoning(c.send, "medium", true, 200);
  assert.equal(r.floor(), "medium");
  const lowering = r.set("low");
  await Promise.resolve();
  assert.equal(c.sent.length, 1);
  assert.equal(c.sent[0].session.delegation.responses.reasoning.effort, "low");
  assert.equal(r.floor(), "low"); // prudente: ya podría estar en bajo
  r.handle({ type: "session.updated", client_event_id: c.sent[0].event_id, session: { delegation: { responses: { reasoning: { effort: "low" } } } } });
  assert.equal(await lowering, true);
  assert.equal(r.floor(), "low");
  const raising = r.set("medium");
  await Promise.resolve();
  assert.equal(r.floor(), "low"); // al subir, sigue contando como bajo hasta la confirmación
  r.handle({ type: "session.updated", client_event_id: c.sent[1].event_id, session: { delegation: { responses: { reasoning: { effort: "medium" } } } } });
  assert.equal(await raising, true);
  assert.equal(r.floor(), "medium");
});

test("una escritura decidida en bajo no se ejecuta; en el nivel base sí", () => {
  const r = new AdaptiveReasoning(channel().send, "medium", true);
  assert.equal(r.mustRetry("create_appointment", "low"), true);
  assert.equal(r.mustRetry("press_button", "low"), true);
  assert.equal(r.mustRetry("create_appointment", "medium"), false);
  assert.equal(r.mustRetry("list_agenda", "low"), false);
});

test("sin confirmación se deja de adaptar, se pide volver al base y el freno sigue hasta confirmarlo", async () => {
  const c = channel();
  const r = new AdaptiveReasoning(c.send, "medium", true, 20);
  assert.equal(await r.set("high"), false);
  assert.equal(r.enabled, false);
  assert.equal(r.mustRetry("create_appointment", "low"), true); // el freno no se apaga con la adaptación
  assert.equal(await r.set("low"), false); // ya no se piden niveles distintos del base
});

test("bajó a low y la subida no se confirma: las escrituras siguen frenadas hasta confirmar el base", async () => {
  const c = channel();
  const r = new AdaptiveReasoning(c.send, "medium", true, 30);
  const lowering = r.set("low");
  await Promise.resolve();
  r.handle({ type: "session.updated", client_event_id: c.sent[0].event_id, session: { delegation: { responses: { reasoning: { effort: "low" } } } } });
  assert.equal(await lowering, true);
  assert.equal(await r.set("medium"), false); // la subida vence sin respuesta
  assert.equal(r.floor(), "low");
  assert.equal(r.mustRetry("save_clinical_review", "low"), true);
  assert.equal(r.active, true);
  // Se pidió volver al base; al confirmarse, el nivel vuelve a contar como base.
  const reset = c.sent.at(-1);
  assert.equal(reset.session.delegation.responses.reasoning.effort, "medium");
  r.handle({ type: "session.updated", client_event_id: reset.event_id, session: { delegation: { responses: { reasoning: { effort: "medium" } } } } });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(r.floor(), "medium");
  assert.equal(r.active, false);
});

test("un error de OpenAI para esa actualización cuenta como no confirmada", async () => {
  const c = channel();
  const r = new AdaptiveReasoning(c.send, "medium", true, 500);
  const pending = r.set("low");
  await Promise.resolve();
  r.handle({ type: "error", client_event_id: c.sent[0].event_id, error: { code: "invalid_value" } });
  assert.equal(await pending, false);
  assert.equal(r.enabled, false);
  assert.equal(r.floor(), "medium"); // nunca se confirmó el bajo, y la vuelta al base no hace falta
});

test("apagado desde la configuración no envía nada", async () => {
  const c = channel();
  const r = new AdaptiveReasoning(c.send, "medium", false);
  assert.equal(await r.set("low"), false);
  assert.equal(c.sent.length, 0);
  assert.equal(r.mustRetry("create_appointment", "low"), false);
});

test("la ruta y el panel usan el razonamiento según la tarea", () => {
  const route = (readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8"));
  assert.match(route, /ADAPTIVE_REASONING_INSTRUCTION/);
  assert.match(route, /reasoning: adaptiveConfig\(intelligence\.reasoning\?\.effort/);
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /reasoningRef\.current\?\.handle\(message\)/);
  assert.match(panel, /mustRetry\(item\.name, decidedWith\)/);
  assert.match(panel, /if \(!retryReasoning( && !engineCall)?\) try \{/);
  assert.match(panel, /nextReasoning\(item\.name, output, reasoning\.baseline, hasWriteIntent\(utteranceRef\.current\)\)/);
});
