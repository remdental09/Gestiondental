// 20-dic-2026, Luis: «No debe haber nada que Niza no pueda hacer que haría un humano… debe poder hacer click en cada botón
// existente dentro de SpeakDent». «Solo no puede eliminar pagos, pero debe poder señalarlos.» Datos ficticios, sin voz real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, sep } from "node:path";
import { protectedControl, isPaymentVoidControl, allowedLink, runLiveUi, needsSpokenYes } from "../lib/live-ui.ts";
import { patientGuard } from "../lib/live-context-route.ts";
import { routeLiveContext } from "../lib/live-context-route.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = path => readFileSync(join(root, path), "utf8");
function sources(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) sources(path, out);
    else if (/\.(tsx?|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test("ninguna zona de SpeakDent queda reservada a la persona (data-live-human-only / HUMAN_ONLY)", () => {
  // lib/niza-rules.ts solo los nombra en el motivo del cambio.
  for (const file of [...sources("app"), ...sources("components"), ...sources("lib")].filter(file => file.split(sep).join("/") !== "lib/niza-rules.ts")) {
    const code = read(file);
    assert.doesNotMatch(code, /data-live-human-only/, file);
    assert.doesNotMatch(code, /\bHUMAN_ONLY\b|isHumanBudgetControl|HUMAN_MESSAGE/, file);
  }
});

test("los botones que antes estaban bloqueados se pueden pulsar", () => {
  for (const label of ["Presupuesto rápido", "Añadir plan", "Nuevo plan de tratamiento", "Imprime cotización", "Cobrar", "Registrar pago o abono",
    "Planificar cuotas", "Reorganizar cuotas", "Enviar link de pago", "Ver presupuesto emitido", "Ver pauta revisada", "Incorporar al borrador", "Imprimir"])
    assert.equal(protectedControl({}, label), false, label);
});

test("lo único que Niza no pulsa: eliminar, anular o retirar un pago", () => {
  for (const label of ["Anular pago", "Eliminar abono", "Retirar pago", "Revertir cobro"]) {
    assert.equal(isPaymentVoidControl(label), true, label);
    assert.equal(protectedControl({}, label), true, label);
  }
  // El servidor también lo rechaza, aunque llegue con confirmación.
  assert.match(read("app/api/niza/payment-adjustments/route.ts"), /if\(action==="void"\)return json\(\{error:"Niza no anula ni retira pagos/);
});

test("un pago que no se puede anular sí se ve y se señala", () => {
  const computer = read("lib/live-computer.ts");
  assert.match(computer, /\[solo a mano: puedes señalarlo\]/);
  assert.match(computer, /protectedControl\(el, label\)\) \{ pointAt\(el\); return PAYMENT_VOID_MESSAGE; \}/);
  assert.match(read("lib/live-ui.ts"), /if \(anchor && !args.direction\) \{\s*const result = await revealUiElement\(anchor, dialog \?\? null\);\s*if \(result.done\) pointAt\(anchor, false\);/);
});

test("press_button sobre «Anular pago» lo señala y no lo pulsa; «Cobrar» sí se pulsa", async () => {
  const button = label => ({
    clicked: 0, isConnected: true, parentElement: null, style: { outline: "", outlineOffset: "" }, pointed: 0,
    getAttribute: k => k === "aria-label" ? label : null, setAttribute() { this.pointed++; }, removeAttribute() {},
    getClientRects: () => [{}], closest: () => null, matches: () => false, scrollIntoView() {}, dispatchEvent() {}, click() { this.clicked++; },
  });
  const cobrar = button("Cobrar"), anular = button("Anular pago");
  const doc = { getElementById: () => null, querySelectorAll: s => s.startsWith("[data-slot") || s.startsWith("select,") ? [] : [cobrar, anular] };
  const restore = Object.fromEntries(["document", "getComputedStyle", "window", "HTMLAnchorElement", "MouseEvent"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, { document: doc, getComputedStyle: () => ({ visibility: "visible" }), window: {}, HTMLAnchorElement: class {}, MouseEvent: class {} });
  try {
    const listed = await runLiveUi("list_buttons", {});
    assert.ok(listed.buttons.includes("Anular pago") && listed.buttons.includes("Cobrar"), "los dos se ven");
    const voided = await runLiveUi("press_button", { label: "Anular pago" });
    assert.equal(voided.pressed, false);
    assert.equal(anular.clicked, 0);
    assert.equal(anular.pointed, 1, "lo señaló");
    // «Cobrar» es delicado: pregunta en voz alta y, con el «sí», lo pulsa.
    const asked = await runLiveUi("press_button", { label: "Cobrar" });
    assert.ok(asked.needsVoiceConfirmation, "pide el sí hablado");
  } finally {
    for (const [k, d] of Object.entries(restore)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
});

test("enlaces y descargas de SpeakDent se pueden abrir", () => {
  assert.equal(allowedLink({ download: true }), true);
  assert.match(read("lib/live-ui.ts"), /window\.open\(el\.href, "_blank", "noopener"\)/);
});

test("con otra ficha abierta, Niza abre la del paciente identificado y sigue (también al guardar)", async () => {
  let view = { section: "Ficha clínica", patientId: 2 };
  const bridge = { active: () => true, blocked: () => false, screen: () => view, wait: async () => {},
    navigate: t => { view = { section: "Ficha clínica", patientId: t.patientId }; return { shown: true, message: "" }; } };
  assert.equal(await routeLiveContext("manage_periodontal_reading", { patientId: 1, confirmationId: "c" }, bridge), null);
  assert.deepEqual(view, { section: "Ficha clínica", patientId: 1 });
  // La identidad sigue siendo obligatoria y lo escrito sin guardar en otro formulario no se pierde.
  assert.match(await routeLiveContext("manage_periodontal_reading", { patientId: "Ana" }, bridge), /identifica una sola ficha/);
  assert.match(await routeLiveContext("manage_periodontal_reading", { patientId: 3 }, { ...bridge, blocked: () => true }), /Conservé el formulario/);
});

test("la revisión farmacológica acepta los clics de Niza; el servidor sigue exigiendo profesional y la misma ficha", () => {
  const card = read("components/pharmacology-transfer-card.tsx");
  assert.doesNotMatch(card, /isTrusted/);
  const route = read("app/api/documentos/traslado-farmacologico/route.ts");
  assert.match(route, /eq\(patients.ownerId,user.userId\)/);
  assert.match(route, /clinicalReviewer\(await loadRegistration/);
});

test("registrar un pago desde su formulario pide el «sí» hablado (Codex, PR 1092)", () => {
  const inForm = { closest: s => s === "[data-live-confirm]" ? {} : null };
  const outside = { closest: () => null };
  assert.equal(needsSpokenYes(inForm, "Confirmar y registrar"), true);
  assert.equal(needsSpokenYes(outside, "Confirmar y registrar"), false);
  assert.equal(needsSpokenYes(outside, "Cobrar"), true);
  assert.match(read("components/budget-payment-dialog.tsx"), /<form onSubmit=\{submit\} data-live-confirm/);
  assert.match(read("lib/live-ui.ts"), /needsSpokenYes\(target\.element, target\.label\) && !approved/);
});

test("el ejecutor deja que la ruta abra la ficha pedida y luego vale la ficha a la vista (Codex, PR 1092)", () => {
  let screen = 2;
  const guard = patientGuard(1, 2, () => screen, () => true);
  assert.equal(guard(), false, "antes de abrirla");
  screen = 1;
  assert.equal(guard(), true, "ya abierta la ficha pedida");
  assert.equal(guard(2), false);
  assert.match(read("components/gpt-live-panel.tsx"), /\(callArgs\.patientId===undefined\|\|callArgs\.patientId===patientAtCall\) && !samePatient\(\)\)throw/);
});
