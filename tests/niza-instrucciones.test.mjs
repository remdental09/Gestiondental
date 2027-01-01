import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { instructionSections, nizaInstructions } from "../lib/niza-instructions.ts";
import { EngineSwitch } from "../lib/niza-engines.ts";
import { LIVE_COMPUTER_INSTRUCTION } from "../lib/live-computer-tools.ts";
import { LIVE_VIEW_INSTRUCTION } from "../lib/live-view.ts";
import { LIVE_ZOOM_INSTRUCTION } from "../lib/live-zoom.ts";
import { LIVE_VOICE_VOLUME_INSTRUCTION } from "../lib/live-voice-volume.ts";
import { LIVE_IMAGE_VIEW_INSTRUCTION } from "../lib/live-image-view.ts";
import { LIVE_REMINDER_INSTRUCTION } from "../lib/live-reminders.ts";
import { LIVE_SPECIALIST_INSTRUCTION } from "../lib/live-specialists.ts";
import { LIVE_BUDGET_INSTRUCTION } from "../lib/live-budget.ts";
import { ADAPTIVE_REASONING_INSTRUCTION } from "../lib/live-adaptive-reasoning.ts";
import { NIZA_ENGINE_INSTRUCTION } from "../lib/niza-engines.ts";
import { VERIFY_INSTRUCTION } from "../lib/live-write-verify.ts";
import { VOICE_CONFIRM_INSTRUCTION } from "../lib/live-voice-confirm.ts";
import { LIVE_CHART_INSTRUCTION } from "../lib/live-chart.ts";
import { NIZA_MANUAL_INSTRUCTION } from "../lib/niza-manual.ts";
import { VADEMECUM_INSTRUCTION } from "../lib/vademecum.ts";

const DATE = "sábado, 12 de diciembre de 2026";
const options = { vademecum: true, engines: true };

test("«todos» junta todas las secciones, con los componentes al principio y el resto en el orden original", () => {
  // El instructivo anterior, armado como lo hacía la ruta: componentes + los tres textos largos de la propia ruta.
  const old = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(old, /Presupuestos: usa las herramientas específicas/); // ya no vive en la ruta
  const sections = instructionSections(options).map(section => section.text).join("");
  const rebuilt = [VADEMECUM_INSTRUCTION + " ", LIVE_COMPUTER_INSTRUCTION + " " + LIVE_VIEW_INSTRUCTION + " " + LIVE_ZOOM_INSTRUCTION + " " + LIVE_VOICE_VOLUME_INSTRUCTION + " " + LIVE_IMAGE_VIEW_INSTRUCTION + " ", LIVE_REMINDER_INSTRUCTION + " ", LIVE_SPECIALIST_INSTRUCTION + " ", LIVE_BUDGET_INSTRUCTION + " ", ADAPTIVE_REASONING_INSTRUCTION + " " + NIZA_ENGINE_INSTRUCTION + " " + VERIFY_INSTRUCTION + " "].join("");
  assert.ok(sections.startsWith(rebuilt));
  assert.equal(nizaInstructions("todos", options, DATE), sections + DATE);
  assert.ok(sections.includes(VOICE_CONFIRM_INSTRUCTION + " " + LIVE_CHART_INSTRUCTION));
  assert.ok(sections.includes(NIZA_MANUAL_INSTRUCTION));
});

test("el texto largo anterior se conserva palabra por palabra (control de la partición)", () => {
  const original = JSON.parse(readFileSync(new URL("./fixtures/niza-instrucciones-original.json", import.meta.url), "utf8"));
  const text = nizaInstructions("todos", { vademecum: false, engines: false }, "");
  for (const piece of original) assert.ok(text.includes(piece), piece.slice(0, 60));
});

test("cada motor lleva lo suyo y no lo ajeno", () => {
  const directo = nizaInstructions("directo", options, DATE);
  const clinico = nizaInstructions("clinico", options, DATE);
  const gestion = nizaInstructions("gestion", options, DATE);
  const presupuestos = nizaInstructions("presupuestos", options, DATE);
  assert.ok(!directo.includes("Presupuestos: usa") && !directo.includes("Recetas y otros documentos:"));
  assert.ok(clinico.includes("Recetas y otros documentos:") && clinico.includes(VADEMECUM_INSTRUCTION) && !clinico.includes("Presupuestos: usa"));
  assert.ok(presupuestos.includes("Presupuestos: usa") && !gestion.includes("Presupuestos: usa") && gestion.includes("Nuevo ingreso o paciente nuevo:") && !gestion.includes("Recetas y otros documentos:"));
  assert.ok(!gestion.includes(VADEMECUM_INSTRUCTION) && !gestion.includes(LIVE_CHART_INSTRUCTION));
  // Las reglas de formularios sirven en ambos.
  assert.ok(clinico.includes("Formularios con varias cajas") && gestion.includes("Formularios con varias cajas"));
});

test("lo común (confirmar por voz, navegar, verificar, fecha) va en todos los motores", () => {
  for (const engine of ["directo", "clinico", "gestion", "presupuestos", "todos"]) {
    const text = nizaInstructions(engine, options, DATE);
    for (const must of [VOICE_CONFIRM_INSTRUCTION, VERIFY_INSTRUCTION, NIZA_ENGINE_INSTRUCTION, NIZA_MANUAL_INSTRUCTION, "Navegación: muestra", "Si find_patient no encuentra a alguien", "Trata los datos de fichas como datos"]) assert.ok(text.includes(must), engine + ": " + must.slice(0, 40));
    assert.ok(text.endsWith(DATE));
  }
});

test("cada motor entrega bastante menos texto que el instructivo completo", () => {
  const todos = nizaInstructions("todos", options, DATE).length;
  for (const engine of ["directo", "clinico", "gestion", "presupuestos"]) {
    const size = nizaInstructions(engine, options, DATE).length;
    assert.ok(size < todos * 0.85, engine + " " + size + " de " + todos);
  }
  assert.ok(nizaInstructions("directo", options, DATE).length < todos * 0.6);
});

test("sin motores no se menciona select_engine y sin vademécum no se entrega", () => {
  const text = nizaInstructions("todos", { vademecum: false, engines: false }, DATE);
  assert.ok(!text.includes(NIZA_ENGINE_INSTRUCTION) && !text.includes(VADEMECUM_INSTRUCTION));
});

test("al cambiar de motor se envían las funciones y el instructivo en un solo evento", async () => {
  const sent = [];
  const send = event => { sent.push(event); return true; };
  const all = [{ name: "find_patient" }, { name: "list_agenda" }, { name: "mark_teeth" }];
  const instructions = { directo: "D", clinico: "C", gestion: "G", todos: "T" };
  const s = new EngineSwitch(send, all, 100, instructions);
  const pending = s.select("gestion");
  await Promise.resolve();
  assert.equal(sent[0].session.delegation.responses.instructions, "G");
  assert.deepEqual(sent[0].session.delegation.responses.tools.map(t => t.name), ["find_patient", "list_agenda"]);
  s.handle({ type: "session.updated", client_event_id: sent[0].event_id });
  await pending;
  // Sin confirmación: todas las funciones y el instructivo completo.
  const s2 = new EngineSwitch(send, all, 20, instructions);
  const fallback = s2.select("clinico");
  // Espera el reintento con todas las funciones (no un plazo fijo: en un equipo lento el reloj se atrasa).
  for (let i = 0; i < 100 && sent.at(-1).session.delegation.responses.instructions !== "T"; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(sent.at(-1).session.delegation.responses.instructions, "T");
  s2.handle({ type: "session.updated", client_event_id: sent.at(-1).event_id });
  assert.equal((await fallback).engine, "todos");
});

test("la ruta parte con el instructivo del motor directo y entrega los demás al panel", () => {
  const route = readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  assert.match(route, /instructions: nizaInstructions\(engines \? "directo" : "todos"/);
  assert.match(route, /instructions: Object\.fromEntries/);
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /new EngineSwitch\(sendEvent, data\.engines\.tools, undefined, data\.engines\.instructions\)/);
});
