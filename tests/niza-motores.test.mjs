import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EngineSwitch, engineHomes, engineTools, enginesEnabled, inEngine, isEngine, selectEngineFunction, SELECT_ENGINE } from "../lib/niza-engines.ts";
import { nextReasoning, requiredReasoning } from "../lib/live-adaptive-reasoning.ts";

const names = ["select_engine", "find_patient", "open_patient_record", "press_button", "mark_teeth", "structure_clinical_evolution", "consult_vademecum", "list_agenda", "create_appointment", "save_budget_draft", "edit_budget_draft", "update_patient_contact", "send_budget_email", "prepare_budget_payment", "register_budget_payment", "list_patient_payments", "create_reminder", "fill_new_patient_form", "fill_form", "funcion_nueva"];
const all = names.map(name => ({ name }));
const loaded = engine => engineTools(all, engine).map(t => t.name);

test("el motor directo es el núcleo: navegar, buscar y operar la pantalla en todos los motores", () => {
  for (const engine of ["directo", "clinico", "gestion"]) {
    for (const name of [SELECT_ENGINE, "find_patient", "open_patient_record", "press_button"]) assert.ok(inEngine(name, engine), name + " en " + engine);
  }
});

test("el motor clínico trae lo clínico y no la agenda ni los presupuestos", () => {
  const clinico = loaded("clinico");
  for (const name of ["mark_teeth", "structure_clinical_evolution", "consult_vademecum", "fill_form"]) assert.ok(clinico.includes(name), name);
  for (const name of ["list_agenda", "create_appointment", "send_budget_email", "prepare_budget_payment", "register_budget_payment", "create_reminder"]) assert.ok(!clinico.includes(name), name);
});

test("gestión trae agenda, recordatorios e ingreso; presupuestos trae borradores, envío y pagos; ninguno trae lo clínico", () => {
  const gestion = loaded("gestion");
  const presupuestos = loaded("presupuestos");
  for (const name of ["list_agenda", "create_appointment", "list_patient_payments", "create_reminder", "fill_new_patient_form", "fill_form"]) assert.ok(gestion.includes(name), name);
  for (const name of ["save_budget_draft", "edit_budget_draft", "send_budget_email", "register_budget_payment", "list_patient_payments", "update_patient_contact", "fill_form"]) assert.ok(presupuestos.includes(name), name);
  for (const name of ["save_budget_draft", "send_budget_email"]) assert.ok(!gestion.includes(name), name);
  for (const name of ["list_agenda", "create_appointment"]) assert.ok(!presupuestos.includes(name), name);
  for (const name of ["mark_teeth", "structure_clinical_evolution", "consult_vademecum"]) assert.ok(!gestion.includes(name) && !presupuestos.includes(name), name);
});

test("una función sin clasificar va en todos los motores: nunca se pierde una capacidad", () => {
  assert.deepEqual(engineHomes("funcion_nueva"), []);
  for (const engine of ["directo", "clinico", "gestion"]) assert.ok(loaded(engine).includes("funcion_nueva"));
});

test("cada motor carga bastante menos que el total real", () => {
  const route = readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  assert.match(route, /liveBudgetFunctions/); // el catálogo completo sigue armándose igual
  assert.ok(loaded("directo").length < all.length / 2);
});

test("toda función conocida de Niza tiene motor (si se agrega una nueva, clasificarla aquí)", () => {
  const sources = ["live-budget", "live-chart", "live-computer-tools", "live-document", "live-form", "live-navigation", "live-screen", "live-patient-intake", "live-specialists", "live-view", "live-reminders", "live-ui", "vademecum", "live-clinical"];
  const found = new Set();
  for (const file of sources) {
    const text = readFileSync(new URL(`../lib/${file}.ts`, import.meta.url), "utf8");
    for (const m of text.matchAll(/name: *"([a-z_]+)"|name:"([a-z_]+)"/g)) found.add(m[1] ?? m[2]);
    const lists = text.match(/const live(Reads|Writes) = \[([^\]]+)\]/g) ?? [];
    for (const list of lists) for (const m of list.matchAll(/"([a-z_]+)"/g)) found.add(m[1]);
  }
  found.add("consult_speakdent_manual");
  const missing = [...found].filter(name => engineHomes(name).length === 0);
  assert.deepEqual(missing, []);
});

test("el orquestador es una función con los cuatro motores", () => {
  assert.equal(selectEngineFunction.name, SELECT_ENGINE);
  assert.deepEqual(selectEngineFunction.parameters.properties.engine.enum, ["directo", "clinico", "gestion", "presupuestos"]);
  assert.ok(isEngine("clinico"));
  assert.ok(!isEngine("finanzas"));
  assert.equal(enginesEnabled(undefined), true);
  assert.equal(enginesEnabled("0"), false);
});

test("cargar un motor no exige más razonamiento y lo que sigue parte del nivel base", () => {
  assert.equal(requiredReasoning(SELECT_ENGINE, "medium"), "low");
  assert.equal(nextReasoning(SELECT_ENGINE, JSON.stringify({ loaded: true, engine: "gestion" }), "medium"), "medium");
});

function channel() {
  const sent = [];
  return { sent, send: event => { sent.push(event); return true; } };
}

test("el motor solo cuenta como cargado cuando OpenAI lo confirma", async () => {
  const c = channel();
  const s = new EngineSwitch(c.send, all, 200);
  assert.equal(s.engine, "directo");
  const pending = s.select("gestion");
  await Promise.resolve();
  assert.equal(s.engine, "directo");
  const tools = c.sent[0].session.delegation.responses.tools.map(t => t.name);
  assert.ok(tools.includes("list_agenda") && !tools.includes("mark_teeth"));
  s.handle({ type: "session.updated", client_event_id: c.sent[0].event_id });
  assert.deepEqual(await pending, { loaded: true, engine: "gestion", message: "Motor cargado: ya puedes usar sus funciones." });
  assert.equal(s.engine, "gestion");
  assert.equal((await s.select("gestion")).message, "Ese motor ya estaba cargado.");
  assert.equal(c.sent.length, 1);
});

test("sin confirmación se piden todas las funciones y, confirmadas, se deja de cambiar (como antes)", async () => {
  const c = channel();
  const s = new EngineSwitch(c.send, all, 50);
  const pending = s.select("clinico");
  await new Promise(resolve => setTimeout(resolve, 70)); // vence el cambio de motor
  assert.equal(c.sent.length, 2);
  assert.equal(c.sent[1].session.delegation.responses.tools.length, all.length);
  s.handle({ type: "session.updated", client_event_id: c.sent[1].event_id });
  const result = await pending;
  assert.equal(result.engine, "todos");
  assert.equal(result.loaded, true);
  assert.equal(s.enabled, false);
  assert.equal((await s.select("gestion")).engine, "todos");
});

test("si tampoco se confirma la carga completa, no se dice cargado y se puede reintentar", async () => {
  const c = channel();
  const s = new EngineSwitch(c.send, all, 20);
  const result = await s.select("clinico");
  assert.equal(result.loaded, false);
  assert.equal(s.engine, "desconocido");
  assert.equal(s.enabled, true);
  const retry = s.select("clinico");
  await Promise.resolve();
  s.handle({ type: "session.updated", client_event_id: c.sent.at(-1).event_id });
  assert.deepEqual(await retry, { loaded: true, engine: "clinico", message: "Motor cargado: ya puedes usar sus funciones." });
});

test("un error de OpenAI para ese cambio pasa a pedir todas", async () => {
  const c = channel();
  const s = new EngineSwitch(c.send, all, 500);
  const pending = s.select("clinico");
  await Promise.resolve();
  s.handle({ type: "error", error: { event_id: c.sent[0].event_id } });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(c.sent.length, 2);
  s.handle({ type: "session.updated", client_event_id: c.sent[1].event_id });
  assert.equal((await pending).engine, "todos");
});

test("la ruta parte con el motor directo y el panel atiende select_engine sin tocar la ficha", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.match(route, /engineTools\(allTools, "directo"\)/);
  assert.match(readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8"), /NIZA_ENGINE_INSTRUCTION/);
  assert.match(route, /const engineData = engines \? \{ tools: allTools, instructions:/);
  assert.match(route, /engines: engineData/);
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /enginesRef\.current\?\.handle\(message\)/);
  assert.match(panel, /if \(!retryReasoning && !engineCall\) try \{/);
});
