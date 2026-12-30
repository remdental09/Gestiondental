import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveStopLedger, STOPPED_CALL_MESSAGE, stopOutcome } from "../lib/live-stop-ledger.ts";
import { scrollStep } from "../lib/live-scroll-control.ts";
import { liveUiFunctions } from "../lib/live-ui.ts";
import { liveComputerFunctions } from "../lib/live-computer-tools.ts";
import { NIZA_RULES, rulesForOrder, voiceLayerRules } from "../lib/niza-rules.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// Datos ficticios: solo nombres de funciones, nunca argumentos ni pacientes.
test("«detente»: lo que estaba en cola no corre y lo ya terminado se informa", () => {
  const ledger = new LiveStopLedger();
  ledger.queued("c1", "find_patient");
  ledger.started("c1"); ledger.finished("c1", "observed");
  ledger.queued("c2", "save_budget_draft");
  ledger.started("c2");
  ledger.queued("c3", "create_appointment");
  ledger.queued("c4", "find_patient");
  const report = ledger.stop();
  assert.deepEqual(report.completed, ["find_patient"]);
  assert.deepEqual(report.running, ["save_budget_draft"]);
  assert.deepEqual(report.notRun, ["create_appointment", "find_patient"]);
  // La escritura en cola ya no se ejecuta; una lectura en cola sí puede correr.
  assert.equal(ledger.blocks("c3", "write", "create_appointment"), true);
  assert.equal(ledger.blocks("c4", "read", "find_patient"), false);
  // La que estaba corriendo termina y queda informada como tal.
  ledger.finished("c2", "verified_success");
  assert.deepEqual(ledger.report().completed, ["find_patient", "save_budget_draft"]);
});

test("lo que esperaba un «sí» o un dato no se informa como hecho (Codex P1)", () => {
  const ledger = new LiveStopLedger();
  for (const [id, phase] of [["a", "awaiting_confirmation"], ["b", "awaiting_input"], ["c", "proposal"], ["d", "partial"], ["e", "unknown"], ["f", undefined]]) {
    ledger.queued(id, "save_reviewed_evolution"); ledger.started(id); ledger.finished(id, phase);
  }
  const report = ledger.stop();
  assert.deepEqual(report.completed, []);
  assert.equal(report.pending.length, 4);
  assert.equal(report.failed.length, 2);
  assert.match(String(stopOutcome(report, false).message), /preparado pero NO hecho/);
});

test("tras «detente» Niza puede seguir mirando la pantalla para ver qué quedó (Codex P2)", () => {
  const ledger = new LiveStopLedger();
  ledger.stop();
  for (const name of ["get_screen_state", "look_at_screen", "list_buttons"]) { ledger.queued(name, name); assert.equal(ledger.blocks(name, "navigate", name), false, name); }
  ledger.queued("m", "scroll_screen");
  assert.equal(ledger.blocks("m", "navigate", "scroll_screen"), true);
});

test("mientras sigue detenida no corre nada que escriba, navegue o haga clic; la orden nueva reanuda", () => {
  const ledger = new LiveStopLedger();
  ledger.queued("old", "send_appointment_email");
  ledger.stop();
  ledger.queued("n1", "click");
  for (const kind of ["write", "navigate", "clinical"]) assert.equal(ledger.blocks("n1", kind, "click"), true, kind);
  assert.equal(ledger.blocks("n1", "read", "look_at_screen"), false);
  ledger.queued("s1", "stop_ui_actions");
  assert.equal(ledger.blocks("s1", "navigate", "stop_ui_actions"), false, "la propia orden de detenerse siempre responde");
  ledger.newOrder();
  ledger.queued("n2", "click");
  assert.equal(ledger.blocks("n2", "write", "click"), false);
  // Lo pedido antes de la orden nueva (en cola o durante la pausa) sigue sin correr aunque llegue otra orden.
  assert.equal(ledger.blocks("old", "write", "send_appointment_email"), true);
  assert.equal(ledger.blocks("n1", "write", "click"), true);
  ledger.skipped("n1");
  assert.deepEqual(ledger.report(), { completed: [], pending: [], failed: [], running: [], notRun: ["send_appointment_email", "click"] });
});

test("el resultado de stop_ui_actions dice el estado real y conserva lo preparado", () => {
  const out = stopOutcome({ completed: ["find_patient"], pending: [], failed: [], running: ["save_budget_draft"], notRun: ["send_appointment_email"] }, true);
  assert.equal(out.stopped, true);
  assert.match(String(out.message), /Quedó sin hacer: send_appointment_email/);
  assert.match(String(out.message), /compruébalo leyendo/);
  assert.match(String(out.message), /quedó tal cual/);
  assert.match(STOPPED_CALL_MESSAGE, /No la repitas hasta que dé una orden nueva/);
});

test("el panel frena la cola: la llamada a stop_ui_actions no espera su turno y las bloqueadas no se ejecutan", () => {
  const panel = read("components/gpt-live-panel.tsx");
  assert.match(panel, /if \(item\.name === "stop_ui_actions" && !staleStop && !uiPausedRef\.current\) pauseUiControl\(\);\n\s*stopLedgerRef\.current\.queued\(item\.call_id, item\.name, responseStart\);/);
  assert.match(panel, /stopLedgerRef\.current\.blocks\(item\.call_id, toolKind\(item\.name\), item\.name\)/);
  assert.match(panel, /\{ blocked: true, stopped: true, executed: false, message: pauseMessage\(\) \}/);
  assert.match(panel, /stopLedgerRef\.current\.finished\(item\.call_id, operationPhase\(JSON\.parse\(output\)\)\)/);
  // Voz y chat escrito pasan por el mismo detector y la misma reanudación.
  assert.match(panel, /if \(isStopUiOrder\(text\)\) pauseUiControl\("stop_voice"\);\n\s*else if \(text\) resumeUiControl\(text\);/);
  assert.match(panel, /if \(isStopUiOrder\(text\)\) pauseUiControl\("stop_chat"\);\n\s*else resumeUiControl\(text\);/);
});

test("«baja un poco» mueve un tercio de la vista; sin amount, casi una vista", () => {
  assert.equal(scrollStep(900, "little"), 315);
  assert.equal(scrollStep(900), 720);
  assert.equal(scrollStep(100, "little"), 80);
  const scroll = liveUiFunctions.find(fn => fn.name === "scroll_screen");
  assert.deepEqual(scroll.parameters.properties.amount.enum, ["little", "page"]);
  const stop = liveComputerFunctions.find(fn => fn.name === "stop_ui_actions");
  assert.match(stop.description, /no ejecuta nada de lo que quedó en cola/);
});

test("del prompt pegado solo entran las reglas que faltaban, enrutadas por su frase", () => {
  for (const [id, order] of [["control-humano-detente", "Niza, detente"], ["permiso-lo-leido-no-es-orden", "Resume el informe recibido"],
    ["error-reintento-sin-duplicar", "Reintenta"], ["contexto-cambio-a-mano", "Lo cambié a mano"], ["avances-breves-sin-narrar-clics", "¿Cómo vas?"]]) {
    assert.equal(NIZA_RULES.find(rule => rule.id === id)?.estado, "vigente", id);
    assert.ok(rulesForOrder(order, 10).some(rule => rule.id === id), order);
  }
  assert.match(voiceLayerRules(), /«detente», «pausa» o «yo lo hago», para de inmediato/);
  // Lo decidido por Luis sigue intacto.
  for (const id of ["paridad-operativa", "permiso-anular-pagos", "confirmar-acciones-destructivas", "vista-telefono-solo-si-lo-pide"]) assert.equal(NIZA_RULES.find(rule => rule.id === id)?.estado, "vigente", id);
  // No se pegó el prompt entero ni se inventó una referencia externa.
  assert.ok(!/skydive/i.test(read("lib/niza-rules.ts")));
});
