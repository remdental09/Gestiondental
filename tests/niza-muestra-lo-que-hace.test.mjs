import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { presentScreenActivity, resultTarget, screenActivity, screenReferenceLines } from "../lib/live-screen-activity.ts";
import { SILENT_STEPS, addStep, endStep, stepFor, stepState } from "../lib/live-steps.ts";
import { cancelPendingAct, setShowcase, showAct } from "../lib/live-showcase.ts";

const json = value => JSON.stringify(value);
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");

test("lo hecho se muestra donde quedó: presupuesto, cita, documento y registros", () => {
  const presupuestos = { kind: "patient", patientId: 7, tab: "presupuestos" };
  assert.deepEqual(resultTarget("make_budget", {}, json({ ok: true, patientId: 7, draftId: "a" })), presupuestos);
  assert.deepEqual(resultTarget("save_budget_draft", { draftId: "a" }, json({ ok: true, saved: true, verified: true, patientId: 7 })), presupuestos);
  assert.deepEqual(resultTarget("create_appointment", { day: "2026-12-28" }, json({ created: true, saved: true, verified: true, appointment: { day: "2026-12-29" } })),
    { kind: "agenda", day: "2026-12-29", view: "day" });
  assert.deepEqual(resultTarget("move_agenda_event", { day: "2026-12-28", newDay: "2026-12-30" }, json({ changed: true })), { kind: "agenda", day: "2026-12-30", view: "day" });
  assert.deepEqual(resultTarget("fill_clinical_document", {}, json({ direct: true, saved: true, patientId: 7, documentId: 3 })), { kind: "patient", patientId: 7, tab: "evoluciones" });
  assert.deepEqual(resultTarget("manage_implant_record", { patientId: 7 }, json({ ok: true, saved: true, verified: true })), { kind: "patient", patientId: 7, tab: "implantologia" });
  assert.equal(resultTarget("mark_teeth", { patientId: 7 }, json({ saved: true, verified: true })).tab, "odontograma");
});

test("si no se hizo nada la pantalla no se mueve; con el «sí» pendiente solo se ve la ficha que va a cambiar", () => {
  assert.equal(resultTarget("make_budget", { patientId: 7 }, json({ ok: false, message: "x" })), undefined);
  assert.equal(resultTarget("make_budget", { patientId: 7 }, json({ blocked: true })), undefined);
  assert.equal(resultTarget("create_appointment", { day: "2026-12-28" }, json({ created: false, nextQuestion: "¿Qué box?" })), undefined);
  assert.equal(resultTarget("create_appointment", { day: "2026-12-28" }, json({ created: false })), undefined);
  assert.equal(resultTarget("cancel_agenda_event", { day: "2026-12-28" }, json({ needsVoiceConfirmation: true })), undefined);
  assert.equal(resultTarget("manage_implant_record", { patientId: 7 }, json({ needsVoiceConfirmation: true })), undefined);
  assert.equal(resultTarget("fill_clinical_document", {}, json({ direct: true, patientId: 7, nextQuestion: "¿Dosis?" })), undefined);
  assert.equal(resultTarget("mark_teeth", { patientId: 7 }, json({ needsVoiceConfirmation: true })).tab, "odontograma");
  assert.equal(resultTarget("click", { label: "Guardar" }, json({ done: true })), undefined);
  assert.equal(resultTarget("make_budget", { patientId: 7 }, "no es json"), undefined);
});

test("la tarjeta detalla el presupuesto y el documento que se va armando", () => {
  assert.deepEqual(screenReferenceLines("make_budget", json({ rows: [{ treatment: "Corona de zirconio", where: "FDI 3.6", amount: 350000 }, { treatment: "Limpieza", amount: null }], totals: { total: 350000 } })),
    ["Corona de zirconio · FDI 3.6 · $350.000", "Limpieza · sin precio", "Total $350.000"]);
  assert.deepEqual(screenReferenceLines("fill_clinical_document", json({ direct: true, summary: "Receta para Ana Prueba" })), ["Receta para Ana Prueba"]);
  assert.equal(screenReferenceLines("make_budget", json({ ok: false })), undefined);
});

test("los pasos se leen: qué, sobre qué y cómo terminó", () => {
  assert.deepEqual(stepFor("click", { label: "Guardar" }, screenActivity("click", {})?.label), { label: "Pulsar", detail: "Guardar" });
  assert.deepEqual(stepFor("select_engine", { engine: "clinico", patient: "Ana Prueba" }), { label: "Buscar paciente", detail: "Ana Prueba" });
  assert.equal(stepFor("select_engine", { engine: "clinico" }), null);
  assert.equal(stepFor("look_at_screen", {}), null);
  assert.equal(stepState(json({ needsVoiceConfirmation: true })), "ask");
  assert.equal(stepState(json({ ok: false, needsChoice: true })), "ask");
  assert.equal(stepState(json({ error: "x" })), "failed");
  assert.equal(stepState(json({ uncertain: true })), "failed");
  assert.equal(stepState(json({ saved: true, verified: true })), "done");
  let steps = [];
  for (let id = 1; id <= 7; id++) steps = addStep(steps, { id, label: "Paso", detail: "", state: "working" });
  assert.deepEqual(steps.map(step => step.id), [3, 4, 5, 6, 7]);
  steps = endStep(endStep(steps, 7, "done"), 7, "failed");
  assert.equal(steps.at(-1).state, "done", "un paso ya terminado no cambia");
});

test("toda función de los motores tiene un nombre legible o es un paso interno", () => {
  const engines = readFileSync(new URL("../lib/niza-engines.ts", import.meta.url), "utf8");
  const names = new Set(["DIRECT", "CLINICAL", "MANAGEMENT"].flatMap(list => [...engines.match(new RegExp(`const ${list} = \\[(.*?)\\];`, "s"))[1].matchAll(/"([a-z_]+)"/g)].map(match => match[1])));
  assert.ok(names.size > 80);
  for (const name of names) if (!SILENT_STEPS.has(name)) assert.notEqual(stepFor(name, { patient: "x" }, screenActivity(name, {})?.label).label, "Trabajar en tu orden", name);
});

const bridge = (screen, extra = {}) => {
  const calls = [];
  return { calls, screen: () => screen, active: () => true, blocked: () => false, settle: async () => {}, focus: async () => { calls.push("focus"); return null; },
    navigate: target => { calls.push("navigate"); screen = { section: "Ficha clínica", patientId: target.patientId, tab: "Presupuestos" }; return { shown: true, message: "" }; }, ...extra };
};
test("lo escrito abre su ficha aunque hubiera otra; una consulta no; y no se desplaza lo que ya se está mirando", async () => {
  const activity = { label: "Armar presupuesto", target: { kind: "patient", patientId: 7, tab: "presupuestos" } };
  const other = { section: "Ficha clínica", patientId: 99, tab: "Evoluciones" };
  const read = bridge(other), write = bridge(other, { switchPatient: true });
  assert.match(await presentScreenActivity(activity, read), /otra ficha/);
  assert.deepEqual(read.calls, []);
  assert.equal(await presentScreenActivity(activity, write), undefined);
  assert.deepEqual(write.calls, ["navigate", "focus"]);
  const looking = bridge({ section: "Ficha clínica", patientId: 7, tab: "Presupuestos" }, { switchPatient: true, visible: () => true });
  await presentScreenActivity(activity, looking);
  assert.deepEqual(looking.calls, []);
  const typing = bridge(other, { switchPatient: true, blocked: () => true });
  assert.match(await presentScreenActivity(activity, typing), /formulario abierto/);
  assert.deepEqual(typing.calls, [], "un formulario con cambios nunca se abandona");
});

test("solo en el computador con pantalla: el puntero nace apagado y el panel lo enciende con esa condición", async () => {
  setShowcase(false);
  await showAct({ isConnected: true }, "click"); // apagado no toca el documento
  assert.match(panel, /setShowcase\(sessionOpen && nizaMode === "pantalla" && !isMobilePhoneBrowser\(\)\)/);
  assert.match(panel, /const step = nizaModeRef\.current === "pantalla" && !mobileSession/);
});

test("una consulta clínica por ID no mueve la pantalla; lo guardado sí se muestra", () => {
  const consulted = JSON.stringify({ patientId: 2, exam: null });
  assert.equal(resultTarget("consult_specialty_record", { patientId: 2, specialty: "periodoncia" }, consulted, { section: "Pacientes" }), undefined);
});

test("detener mientras el puntero viaja anula el clic, aunque se reanude enseguida", async () => {
  const saved = Object.fromEntries(["document", "window", "requestAnimationFrame", "cancelAnimationFrame"].map(key => [key, globalThis[key]]));
  const node = () => ({ style: {}, dataset: {}, replaceChildren() {}, hidden: false, isConnected: true, setAttribute() {}, appendChild() {}, remove() {}, contains: () => true, getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }) });
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), { createElement: node, body: node(), elementFromPoint: () => null }),
    window: { innerWidth: 1366, innerHeight: 768, matchMedia: () => ({ matches: false }) },
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => undefined,
  });
  try {
    setShowcase(true);
    assert.equal(await showAct(node(), "click"), true);
    const stopped = showAct(node(), "click");
    cancelPendingAct();
    assert.equal(await stopped, false);
    const closed = showAct(node(), "click");
    setShowcase(false); setShowcase(true);
    assert.equal(await closed, false);
    setShowcase(false);
  } finally { Object.assign(globalThis, saved); }
  assert.match(panel, /const pauseUiControl = \(source: StopSource = "stop_tool"\) => \{[\s\S]{0,150}stopLedgerRef\.current\.stop\(source\);\s*cancelPendingAct\(\);/);
  assert.equal(panel.match(/cancelPendingAct\(\);\n\s*stopUiActions\(\);/g)?.length, 2, "cerrar la sesión también lo anula");
});
