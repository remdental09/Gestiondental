import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsSpokenYes, runLiveUi, isMutatingButton, liveUiFunctions, liveUiNames, normalizeLabel, pickButton } from '../lib/live-ui.ts';

const buttons = ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Guardar evolución', 'Odontograma', 'Pieza o zona'].map((label, index) => ({ label, index }));

test('voz: encuentra el botón por su texto, sin tildes ni mayúsculas', () => {
  assert.equal(pickButton('comprimir todo', buttons).match.label, 'Comprimir todo');
  assert.equal(pickButton('ver anuladas', buttons).match.label, 'Ver anuladas (2)');
  assert.equal(pickButton('Ver anuladas', buttons).match.label, 'Ver anuladas (2)');
  assert.equal(pickButton('odontograma', buttons).match.label, 'Odontograma');
});

test('voz: si dos botones calzan, pregunta cuál en vez de adivinar', () => {
  const result = pickButton('todo', buttons);
  assert.equal(result.match, undefined);
  assert.deepEqual(result.ambiguous, ['Comprimir todo', 'Expandir todo']);
  assert.deepEqual(pickButton('inexistente', buttons), {});
});

test('voz: comprimir, expandir, filtrar, guardar y enviar no piden confirmación', () => {
  for (const label of ['Comprimir todo', 'Expandir todo', 'Ver anuladas (2)', 'Odontograma', 'Semana', 'Pieza o zona', 'Hoy', 'Guardar evolución', 'Aceptar y guardar', 'Enviar correo', 'Reenviar código']) assert.equal(isMutatingButton(label), false, label);
});

test('voz: eliminar, anular, descartar, cobrar, firmar y cerrar sesión sí piden confirmación', () => {
  // 31-dic-2026: la palabra suelta no basta para preguntar.
  for (const label of ['Guardar borrador', 'Guardar cambios del borrador', 'Editar borrador', 'Volver al borrador original', 'Prestaciones borradas (2)', 'Borrar la búsqueda', 'Limpiar filtros', 'Restaurar', 'Saldo $50 por cobrar']) assert.equal(isMutatingButton(label), false, label);
  for (const label of ['Borrar', 'Borrar evolución de la pieza', 'Eliminar borrador', 'Descartar borrador', 'Limpiar ficha (pruebas)', 'Cobrar', 'Firmar', 'Emitir con QR']) assert.equal(isMutatingButton(label), true, label);
  for (const label of ['Sí, eliminar', 'Anular evolución', 'Cerrar sesión', 'Cancelar cita', 'Descartar', 'Cobrar', 'Firmar']) assert.equal(isMutatingButton(label), true, label);
});

test('las funciones de pantalla están declaradas y conectadas al asistente', () => {
  assert.deepEqual([...liveUiNames].sort(), liveUiFunctions.map(f => f.name).sort());
  assert.equal(normalizeLabel('  Ñandú  Á '), 'nandu a');
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /liveUiNames\.has\(item\.name\)/);
  const clinical = readFileSync(new URL('../lib/live-clinical.ts', import.meta.url), 'utf8');
  assert.match(clinical, /liveUiFunctions/);
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /press_button/);
});

test('voz: elige la opción de una lista por su texto y pregunta si hay varias parecidas', () => {
  const states = ['Sin hallazgos', 'Caries', 'Corona', 'Corona provisoria', 'Ausente'].map((label, index) => ({ label, index }));
  assert.equal(pickButton('sin hallazgos', states).match.label, 'Sin hallazgos');
  assert.equal(pickButton('ausente', states).match.label, 'Ausente');
  assert.equal(pickButton('corona', states).match.label, 'Corona');
  assert.deepEqual(pickButton('coro', states).ambiguous, ['Corona', 'Corona provisoria']);
});

test('la voz cubre listas y campos, usa el código automático primero y pregunta cuando duda', () => {
  assert.ok(liveUiNames.has('select_option') && liveUiNames.has('fill_field'));
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(session, /pregunta siempre, sin miedo/);
  assert.match(session, /set_tooth_status, set_tooth_surface/);
  assert.match(session, /select_option/);
  const ui = readFileSync(new URL('../lib/live-ui.ts', import.meta.url), 'utf8');
  assert.match(ui, /\[tabindex\]:not\(\[tabindex="-1"\]\)/);
  assert.match(ui, /input\[type="submit"\]/);
  assert.match(ui, /runControlAction/);
});

test("dos controles iguales no se confunden con un único botón", () => {
  const result = pickButton("Editar", [{label:"Editar",index:0,context:"Evolución del lunes"},{label:"Editar",index:1,context:"Evolución del martes"}]);
  assert.equal(result.match, undefined);
  assert.deepEqual(result.ambiguous, ["Editar (Evolución del lunes)", "Editar (Evolución del martes)"]);
});

test("los pagos se revisan antes de anular", () => {
  for (const label of ["Nuevo presupuesto", "Planes de tratamiento", "Imprime cotización", "Cobrar", "Planificar cuotas", "Enviar link de pago", "Registrar pago o abono", "Ver pauta revisada", "Presupuestar"]) assert.equal(needsSpokenYes({},label),label==="Cobrar",label);
  for (const label of ["Anular pago", "Eliminar abono", "Retirar pago"]) assert.equal(needsSpokenYes({}, label), true, label);
  const clinical = readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  assert.doesNotMatch(clinical, /get_drive_backup_snapshot/);
});

test("la interfaz pulsa el control visible correcto, también en presupuestos, y espera la confirmación para anular", async () => {
  const button = (label, { human = false, context = "", disabled = false } = {}) => ({
    clicked: 0, isConnected: true, parentElement: context ? {parentElement:null,getAttribute:k=>k==="aria-label"?context:null} : null,
    getAttribute: k => k==="aria-label"?label:null,
    getClientRects: () => [{}], closest: selector => human && selector.includes("[data-live-human-only]") ? {} : null,
    matches: s => disabled && s===":disabled", scrollIntoView() {}, dispatchEvent() {}, click() { this.clicked++; },
  });
  const wrong = button("Editar", {context:"Primer registro"});
  const right = button("Editar", {context:"Segundo registro"});
  const marked = button("Imprimir", {human:true});
  const voidPayment = button("Anular pago");
  const disabled = button("Guardar", {disabled:true});
  const doc = {getElementById:()=>null,querySelectorAll:s=>s.startsWith("[data-slot") ? [] : s.startsWith("select,") ? [] : [wrong,right,marked,disabled,voidPayment]};
  const restore = Object.fromEntries(["document","getComputedStyle","window","HTMLAnchorElement","MouseEvent"].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.assign(globalThis,{document:doc,getComputedStyle:()=>({visibility:"visible"}),window:{},HTMLAnchorElement:class {},MouseEvent:class {}});
  try {
    assert.equal((await runLiveUi("press_button",{label:"Editar"})).pressed,false);
    assert.equal((await runLiveUi("press_button",{label:"Editar",context:"segundo"})).pressed,true);
    assert.equal((await runLiveUi("press_button",{label:"Imprimir"})).pressed,true);
    assert.equal((await runLiveUi("press_button",{label:"Anular pago"})).needsVoiceConfirmation,true);
    assert.equal((await runLiveUi("press_button",{label:"Guardar"})).pressed,false);
    assert.deepEqual((await runLiveUi("list_buttons",{query:"segundo"})).buttons,["Editar (Segundo registro)"]);
    assert.equal(wrong.clicked,0);
    assert.equal(right.clicked,1);
    assert.equal(marked.clicked,1);
    assert.equal(voidPayment.clicked,0);
  } finally {
    for (const [k, d] of Object.entries(restore)) if (d) Object.defineProperty(globalThis,k,d); else delete globalThis[k];
  }
});


test("voz: pulsa una tarjeta interactiva enfocabile como un botón", async () => {
  const card = {
    tagName: "DIV", clicked: 0, isConnected: true, parentElement: null,
    getAttribute: key => key === "aria-label" ? "Acceso rápido" : null,
    textContent: "", title: "", getClientRects: () => [{}],
    closest: () => null, matches: () => false, scrollIntoView() {}, dispatchEvent() {},
    click() { this.clicked++; },
  };
  const doc = {
    getElementById: () => null,
    querySelectorAll: selector => selector.startsWith("button,") ? [card] : [],
  };
  const keys = ["document", "getComputedStyle", "window", "HTMLAnchorElement", "MouseEvent"];
  const restore = Object.fromEntries(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, {
    document: doc, getComputedStyle: () => ({ visibility: "visible" }),
    window: {}, HTMLAnchorElement: class {}, MouseEvent: class {},
  });
  try {
    const result = await runLiveUi("press_button", { label: "Acceso rápido" });
    assert.equal(result.pressed, true);
    assert.equal(card.clicked, 1);
  } finally {
    for (const [key, descriptor] of Object.entries(restore)) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
});

test("las distintas etiquetas de anulación requieren confirmación", async () => {
  const { isPaymentVoidControl } = await import("../lib/live-ui.ts");
  for (const label of ["Anular pago", "Eliminar abono", "Retirar pago", "Reembolsar pago", "Pago: anular", "Borrar voucher"]) assert.ok(isPaymentVoidControl(label), label);
  for (const label of ["Registrar pago o abono", "Imprimir cartola", "Comprobante interno", "Ver voucher original", "Guardar evolución", "Anular cita"]) assert.equal(isPaymentVoidControl(label), false, label);
  assert.ok(needsSpokenYes(null,"Revertir cobro"));
});

test("abrir el formulario de anulación no pide el «sí»; confirmarla, sí",()=>{
  const opener={closest:selector=>selector==="[data-live-opens]"?{}:null};
  assert.equal(needsSpokenYes(opener,"Anular pago"),false);
  assert.equal(needsSpokenYes({closest:()=>null},"Confirmar anulación"),true);
  assert.equal(needsSpokenYes(null,"Anular pago"),true);
  assert.match(readFileSync(new URL("../components/payment-void.tsx",import.meta.url),"utf8"),/data-live-opens onClick=\{\(\)=>setOpen\(true\)\}/);
});
