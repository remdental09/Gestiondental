// Niza: lecturas administrativas (caja y «a quién llamar») y recorrido de una jornada clínica solo con voz.
// Datos ficticios. Esto NO reemplaza la prueba con voz real en consulta (AGENTS.md, principio 11): comprueba que cada paso
// de la jornada tiene una herramienta de voz, que el motor correcto la carga y que lo que escribe pide el «sí» hablado.
import test from "node:test";
import assert from "node:assert/strict";
import { liveAdminFunctions, liveAdminNames, runLiveAdmin } from "../lib/live-admin.ts";
import { engineHomes, inEngine, SELECT_ENGINE } from "../lib/niza-engines.ts";
import { engineForOrder } from "../lib/niza-order-guide.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { readFileSync } from "node:fs";

const fetcher = routes => async url => { const hit = routes[url.split("?")[0]]; return hit ? { ok: hit.ok !== false, data: hit.data } : { ok: false, data: { error: "sin ruta " + url } }; };
const money = (count, total) => ({ count, total });
const emptyByMethod = { efectivo: money(0, 0), debito: money(0, 0), credito: money(0, 0), transferencia: money(0, 0), otro: money(0, 0) };

test("caja abierta: Niza lee cobrado, efectivo esperado y pagos fuera de caja, sin tocar nada", async () => {
  const out = await runLiveAdmin("get_cash_status", {}, fetcher({ "/api/caja": { data: {
    today: "2026-12-15", lastFund: 20000, outside: [{ id: 9 }],
    detail: { session: { id: 1, openedAt: "2026-12-15T11:00:00Z", openedByName: "Prueba Uno" }, payments: [], backdated: [], movements: [{ id: 1, voidedAt: null }, { id: 2, voidedAt: "x" }],
      summary: { openingAmount: 20000, collected: 85000, cashPayments: 30000, incomes: 0, expenses: 5000, expectedCash: 45000, byMethod: { ...emptyByMethod, efectivo: money(1, 30000), debito: money(2, 55000) } } } } } }));
  assert.equal(out.done, true);
  assert.equal(out.open, true);
  assert.equal(out.collected, 85000);
  assert.equal(out.expectedCash, 45000);
  assert.equal(out.movements, 1, "un movimiento anulado no cuenta");
  assert.deepEqual(out.byMethod.Débito, { pagos: 2, total: 55000 });
  assert.equal(out.byMethod.Crédito, undefined, "medios sin pagos no se leen");
  assert.match(out.message, /Caja abierta/);
  assert.match(out.message, /1 pago registrado fuera de la caja/);
});

test("caja cerrada: dice que no está abierta y el fondo anterior; si falla la lectura, no da cifras", async () => {
  const closed = await runLiveAdmin("get_cash_status", {}, fetcher({ "/api/caja": { data: { today: "2026-12-15", detail: null, outside: [], lastFund: 15000 } } }));
  assert.equal(closed.open, false);
  assert.match(closed.message, /no está abierta/);
  assert.match(closed.message, /15\.000/);
  const failed = await runLiveAdmin("get_cash_status", {}, fetcher({ "/api/caja": { ok: false, data: { error: "No se pudo leer la caja. Intenta de nuevo." } } }));
  assert.equal(failed.done, false);
  assert.match(failed.message, /No des una cifra/);
  assert.equal(failed.collected, undefined);
});

const entry = (patientId, name, extra = {}) => ({ patientId, name, phone: "+56 9 0000 0000", detail: "detalle", contactedOn: null, message: "mensaje", whatsapp: "https://wa.me/x", ...extra });
const lists = { sinCita: [entry(1, "Ana Prueba", { inTreatment: true }), entry(2, "Beto Prueba")], inactivos: [], presupuestos: [entry(3, "Cami Prueba", { expired: true })], morosos: [entry(4, "Dani Prueba", { owed: 120000 }), entry(5, "Eli Prueba", { owed: 80000 }), entry(6, "Fer Prueba", { owed: 1000 })] };

test("«a quién llamar»: cuatro listas con cantidad, primeros nombres, sin teléfonos ni mensajes", async () => {
  const out = await runLiveAdmin("list_call_lists", { limit: 2 }, fetcher({ "/api/llamar": { data: { today: "2026-12-15", months: 12, lists } } }));
  assert.equal(out.done, true);
  assert.deepEqual(out.lists.map(item => [item.list, item.count]), [["sinCita", 2], ["inactivos", 0], ["presupuestos", 1], ["morosos", 3]]);
  const morosos = out.lists.find(item => item.list === "morosos");
  assert.equal(morosos.truncated, true);
  assert.equal(morosos.entries.length, 2);
  assert.equal(morosos.entries[0].owed, 120000);
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /\+56 9|wa\.me|"message":"mensaje"/, "no se leen teléfonos ni enlaces");
  assert.equal(out.readOnly, true);
});

test("«a quién llamar»: una lista, meses al pedido, y listas inválidas o vacías se dicen claro", async () => {
  let asked = "";
  const call = async url => { asked = url; return { ok: true, data: { today: "x", months: 24, lists } }; };
  const one = await runLiveAdmin("list_call_lists", { list: "morosos", months: 24 }, call);
  assert.equal(asked, "/api/llamar?meses=24");
  assert.equal(one.lists.length, 1);
  assert.equal(one.lists[0].entries.length, 3);
  const bad = await runLiveAdmin("list_call_lists", { list: "todos" }, call);
  assert.equal(bad.done, false);
  assert.deepEqual(bad.validLists, ["sinCita", "inactivos", "presupuestos", "morosos"]);
  const empty = await runLiveAdmin("list_call_lists", {}, async () => ({ ok: true, data: { lists: { sinCita: [], inactivos: [], presupuestos: [], morosos: [] } } }));
  assert.match(empty.message, /no hay a quién llamar/);
  const down = await runLiveAdmin("list_call_lists", {}, async () => ({ ok: false, data: { error: "No se pudieron armar las listas." } }));
  assert.equal(down.done, false);
  assert.match(down.message, /No des una cantidad/);
});

test("cartera: 55 deudores, total completo en cada página y sin sumar solo los visibles", async () => {
  const morosos = Array.from({ length: 55 }, (_, i) => entry(i + 1, "Paciente ficticio " + (i + 1), { owed: (55 - i) * 1000 }));
  const call = fetcher({ "/api/llamar": { data: { lists: { morosos } } } });
  const first = await runLiveAdmin("list_call_lists", { list: "morosos", limit: 10 }, call);
  assert.equal(first.lists[0].count, 55);
  assert.equal(first.lists[0].totalOwed, 1540000);
  assert.equal(first.lists[0].entries.length, 10);
  assert.equal(first.lists[0].nextOffset, 10);
  assert.match(first.message, /1\.540\.000/);
  const seen = [];
  let offset = 0;
  do {
    const page = await runLiveAdmin("list_call_lists", { list: "morosos", limit: 40, offset }, call);
    assert.equal(page.done, true);
    assert.equal(page.lists[0].totalOwed, 1540000);
    seen.push(...page.lists[0].entries.map(e => e.patientId));
    offset = page.lists[0].nextOffset;
  } while (offset !== null);
  assert.deepEqual(seen, morosos.map(e => e.patientId));
  assert.equal(engineForOrder("Qué pacientes me deben y cuánto me deben en total"), "gestion");
});

test("cartera: cero es válido solo con lista vacía verificada; datos incompletos no generan una cifra", async () => {
  const call = morosos => fetcher({ "/api/llamar": { data: { lists: morosos === undefined ? {} : { morosos } } } });
  const empty = await runLiveAdmin("list_call_lists", { list: "morosos" }, call([]));
  assert.equal(empty.lists[0].totalOwed, 0);
  assert.equal(empty.lists[0].nextOffset, null);
  for (const invalid of [undefined, [entry(1, "Paciente ficticio")], [entry(2, "Paciente ficticio", { owed: NaN })]]) {
    const result = await runLiveAdmin("list_call_lists", { list: "morosos" }, call(invalid));
    assert.equal(result.done, false);
    assert.equal(result.lists, undefined);
  }
});

test("las herramientas administrativas viven en el motor de gestión, consultan datos y derivan las escrituras a una revisión", () => {
  assert.deepEqual(liveAdminFunctions.map(fn => fn.name).sort(), [...liveAdminNames].sort());
  for (const name of liveAdminNames) {
    assert.deepEqual(engineHomes(name), ["gestion"], name);
    assert.ok(!inEngine(name, "clinico"), name + " no va en el clínico");
  }
  const gestion = nizaInstructions("gestion", { engines: true }, "");
  assert.match(gestion, /get_cash_status/);
  assert.match(gestion, /list_call_lists/);
  assert.match(gestion, /manage_clinic_operations/);
  assert.match(gestion, /La persona debe indicar los valores y confirmar/);
  assert.doesNotMatch(nizaInstructions("clinico", { engines: true }, ""), /get_cash_status/);
});

// Una jornada típica, paso a paso: [lo que dice el profesional, herramienta, motor que debe cargar]. Sin mouse ni teclado.
const JORNADA = [
  ["«Niza, ¿qué pacientes tengo hoy?»", "list_agenda", "gestion"],
  ["«Abre la ficha de Ana Prueba»", "find_patient", "directo"],
  ["«Muéstrame el odontograma»", "open_patient_record", "directo"],
  ["«Dicto la evolución de hoy…»", "structure_clinical_evolution", "clinico"],
  ["«Marca la 3.6 con caries oclusal»", "mark_teeth", "clinico"],
  ["«Guarda la evolución»", "save_reviewed_evolution", "clinico"],
  ["«Hazle una receta»", "fill_clinical_document", "clinico"],
  ["«Que el paciente llegó / se atendió»", "set_appointment_status", "gestion"],
  ["«Agéndale control en dos semanas»", "create_appointment", "gestion"],
  ["«Registra el abono de Ana»", "register_budget_payment", "presupuestos"],
  ["«¿Cómo va la caja?»", "get_cash_status", "gestion"],
  ["«¿A quién tengo que llamar?»", "list_call_lists", "gestion"],
  ["«Recuérdame revisar los insumos el viernes»", "create_reminder", "gestion"],
  ["«Cierra esa ventana»", "close_window", "directo"],
];

test("jornada clínica: cada paso tiene herramienta de voz en el motor correcto, y select_engine llega a todos", () => {
  for (const [frase, tool, engine] of JORNADA) {
    assert.ok(engineHomes(tool).includes(engine), `${frase}: ${tool} debería estar en el motor ${engine}`);
    assert.ok(inEngine(SELECT_ENGINE, engine), "select_engine está en todos los motores");
  }
});

test("jornada clínica: ningún paso depende de clic o teclado y lo que escribe en la ficha pide el «sí» hablado o verifica", () => {
  for (const [frase, tool] of JORNADA) assert.ok(!["click", "type_text", "press_key", "fill_field"].includes(tool), `${frase} usa ${tool}`);
  const source = readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  const writes = source.match(/export const liveWrites = \[([^\]]*)\]/)[1];
  for (const tool of ["set_tooth_surface", "set_appointment_status", "register_budget_payment"].filter(name => writes.includes(name) || name === "register_budget_payment")) assert.ok(engineHomes(tool).length > 0, tool);
  assert.match(source, /const direct = \[[^\]]*"mark_teeth"/, "marcar el odontograma vale con la orden y se relee");
  assert.match(source, /fn\.name === "save_clinical_review"/, "guardar una revisión clínica pide el sí hablado");
  const budget = readFileSync(new URL("../lib/live-budget.ts", import.meta.url), "utf8");
  assert.match(budget, /register_budget_payment con reviewId exacto, lee su pregunta y solo tras el sí repite con confirmationId/, "el cobro pide revisión y confirmación hablada");
});
