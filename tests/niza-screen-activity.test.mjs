import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { screenActivity, presentScreenActivity, screenReferenceLines } from "../lib/live-screen-activity.ts";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("las consultas muestran el destino y la búsqueda solicitada", () => {
  assert.deepEqual(screenActivity("find_patient", { query: " Ana Pérez " }).target,
    { kind: "section", section: "Pacientes", search: "Ana Pérez" });
  assert.deepEqual(screenActivity("list_patient_images", { patientId: 12 }).target,
    { kind: "patient", patientId: 12, tab: "imagenes" });
  assert.deepEqual(screenActivity("get_evolution", { patientId: 12, evolutionId: 9 }).target.evolutionIds, [9]);
  assert.deepEqual(screenActivity("list_patient_payments", {}, { section: "Ficha clínica", patientId: 12 }).target,
    { kind: "patient", patientId: 12, tab: "pagos" });
  assert.equal(screenActivity("get_patient_record", { patientId: -1 }).target, undefined);
  assert.equal(screenActivity("look_at_screen", {}), null);
  assert.equal(screenActivity("consult_specialty_record", { patientId: 12, specialty: "periodoncia" }).target.tab, "periodontograma");
});

test("los resultados de catálogo se muestran con campos permitidos", () => {
  assert.deepEqual(screenReferenceLines("consult_dental_knowledge", JSON.stringify({
    matches: [{ termino: "Gingivitis", especialidad: "Periodoncia", internal: "oculto" }],
  })), ["Gingivitis · Periodoncia"]);
  assert.deepEqual(screenReferenceLines("consult_clinical_catalog", JSON.stringify({
    result: { resultados: [{ codigo: "A1", nombre: "Control", grupo: "Clínica" }] },
  })), ["Control · A1 · Clínica"]);
  assert.equal(screenReferenceLines("get_patient_record", '{"matches":[{"nombre":"Paciente"}]}'), undefined);
  assert.equal(screenReferenceLines("consult_dental_knowledge", '{"error":"falló"}'), undefined);
});

test("agenda muestra el día o la semana solicitada y rechaza fechas inválidas", () => {
  assert.deepEqual(screenActivity("create_appointment", { day: "2026-12-15" }), {label:"Agendar cita"});
  assert.equal(screenActivity("find_patient", {query:"Persona de prueba"}, undefined, true).target,undefined);
  assert.equal(screenActivity("get_appointment_availability", {day:"2026-12-15"}, undefined, true).target,undefined);
  assert.deepEqual(screenActivity("list_agenda", { from: "2026-12-14", to: "2026-12-20" }).target,
    { kind: "agenda", day: "2026-12-14", view: "week" });
  assert.deepEqual(screenActivity("get_appointment_availability", { day: "2026-02-30" }).target,
    { kind: "section", section: "Agenda" });
});

function bridge(initial, options = {}) {
  let screen = initial;
  const calls = [];
  return {
    calls,
    screen: () => screen,
    active: () => options.active !== false,
    blocked: () => !!options.blocked,
    navigate: target => {
      calls.push(["navigate", target]);
      if (options.denied) return { shown: false, message: "Sin acceso" };
      if (target.kind === "patient") screen = { section: "Ficha clínica", patientId: target.patientId, tab: options.wrongTab ? "Historial" : "Imagenología" };
      if (target.kind === "section") screen = { section: target.section };
      if (target.kind === "agenda") screen = { section: "Agenda" };
      return { shown: true, message: "Abriendo" };
    },
    settle: async () => { calls.push(["settle"]); },
    focus: async target => { calls.push(["focus", target]); return { inView: !options.focusFailed, point: "vista", message: "No visible" }; },
  };
}

test("abre y enfoca antes de terminar la presentación", async () => {
  const b = bridge({ section: "Inicio" });
  const activity = screenActivity("list_patient_images", { patientId: 12 });
  assert.equal(await presentScreenActivity(activity, b), undefined);
  assert.deepEqual(b.calls.map(c => c[0]), ["navigate", "settle", "focus"]);
});

test("conserva otra ficha, ediciones pendientes y sesiones cerradas", async () => {
  const activity = screenActivity("list_patient_images", { patientId: 12 });
  for (const b of [
    bridge({ section: "Ficha clínica", patientId: 99 }),
    bridge({ section: "Inicio" }, { blocked: true }),
    bridge({ section: "Inicio" }, { active: false }),
  ]) {
    await presentScreenActivity(activity, b);
    assert.deepEqual(b.calls, []);
  }
});

test("no enfoca una vista rechazada, equivocada o fuera de pantalla", async () => {
  const activity = screenActivity("list_patient_images", { patientId: 12 });
  const denied = bridge({ section: "Inicio" }, { denied: true });
  assert.equal(await presentScreenActivity(activity, denied), "Sin acceso");
  const wrong = bridge({ section: "Inicio" }, { wrongTab: true });
  assert.match(await presentScreenActivity(activity, wrong), /a la vista/);
  assert.deepEqual(wrong.calls.map(c => c[0]), ["navigate", "settle"]);
  const hidden = bridge({ section: "Inicio" }, { focusFailed: true });
  assert.equal(await presentScreenActivity(activity, hidden), "No visible");
});

test("el panel presenta solo con petición expresa en el turno vigente y modo con pantalla", () => {
  const panel = source("components/gpt-live-panel.tsx");
  assert.match(panel, /displayAllowed && nizaModeRef\.current === "pantalla" && !taskStop && !retryReasoning && !engineCall/);
  assert.ok(panel.indexOf("await presentScreenActivity(activity") < panel.indexOf("const { dialogs } = await withVoiceDialogs"));
  assert.match(panel, /data-testid="niza-screen-activity"/);
  assert.match(panel, /displayGate\(\{ mobile: mobileSession, latest: utteranceRef\.current, atCall: turnAtCall, sameTurn: sameTurnAtCall\(\) \}\)/);
  assert.match(panel, /allowPresentation:displayAllowed/);
  // Las consultas pueden mostrarse en computador; lo que escribe se muestra con el recibo (22-dic-2026).
  assert.match(source("lib/live-view.ts"), /La app muestra sola en el computador cada paso/);
  assert.match(panel, /uiPausedRef\.current \|\| blockedBudgetNavigation/);
  assert.doesNotMatch(source("lib/live-view.ts"), /Abre solo la vista que el profesional pide ver explícitamente/);
  assert.match(source("lib/live-view.ts"), /No llames show_app por tu cuenta si no lo pidió/);
  assert.match(source("app/page.tsx"), /target\.section==="Pacientes" && target\.search!==undefined\)setSearch\(target\.search\)/);
});

test("los exámenes recibidos abren su sección por el id interno, no por el nombre visible", () => {
  assert.deepEqual(screenActivity("list_received_medical", {}).target, { kind: "section", section: "Exámenes y pases" });
});
