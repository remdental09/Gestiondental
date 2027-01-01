import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runDraftOperation } from "../lib/budget-draft-service.ts";
import { isBudgetDiscardRequest, budgetDiscardAuthorization } from "../lib/niza-budget-presentation.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";

// Caso de Luis (20-dic-2026, chat escrito en el celular): la ficha de prueba tenía 4 borradores (2 vacíos y 2 con
// «Instalación de implante endoóseo»). «Elimina los otros 3» + «Sí» → «No se descartó ninguno». D1 local, datos ficticios.
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");
const SPACE = "clinica-ficticia", USER = "dentista-ficticio", ANA = 7, OTRA = 8;

async function setup() {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('x')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "descartar-" + crypto.randomUUID() } });
  const db = await mf.getD1Database("DB");
  await db.batch([
    "CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT,name TEXT)",
    `INSERT INTO patients VALUES(${ANA},'${SPACE}','Paciente Ficticia Uno')`,
    `INSERT INTO patients VALUES(${OTRA},'${SPACE}','Paciente Ficticia Dos')`,
  ].map(s => db.prepare(s)));
  const sql = readFileSync(new URL("../drizzle/0079_budget_drafts.sql", import.meta.url), "utf8").replace(/^--(?!>).*$/gm, "");
  await db.batch(sql.split("--> statement-breakpoint").map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  const ctx = {
    db, owner: { space: SPACE, user: USER },
    readBudget: async () => null, persist: async () => ({ status: 500, body: {} }),
    patient: async id => db.prepare("SELECT id,name FROM patients WHERE owner_id=? AND id=?").bind(SPACE, id).first(),
    budgetSource: async () => null, hasPayments: async () => false,
  };
  return { mf, db, ctx };
}
const implante = { label: "Instalación de implante endoóseo", toothInput: "3.6", priceInput: "$745.000" };
const insertEmpty = (db, patientId, at) => db.prepare("INSERT INTO budget_drafts(id,space_id,user_id,patient_id,title,items,status,revision,channel,created_at,updated_at) VALUES(?,?,?,?,'Presupuesto de tratamiento',?,'draft',1,'niza',?,?)")
  .bind(crypto.randomUUID(), SPACE, USER, patientId, JSON.stringify([{ label: "", amount: 0, phase: "Fase 1", discountPercent: 0 }]), at, at).run();

/** Deja la ficha como en la captura: 2 vacíos (de antes del arreglo) y 2 con el implante. */
async function fichaDeLaCaptura(db, ctx) {
  const full = [];
  for (let i = 0; i < 2; i++) {
    const d = await runDraftOperation("create", { patientId: ANA, newDraft: true }, ctx);
    const e = await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "add", row: implante, numbering: "fdi" }, ctx);
    assert.equal(e.ok, true, JSON.stringify(e));
    full.push(d.draftId);
  }
  await insertEmpty(db, ANA, "2026-12-20T03:00:00.000Z");
  await insertEmpty(db, ANA, "2026-12-20T03:01:00.000Z");
  const list = await runDraftOperation("list", { patientId: ANA }, ctx);
  assert.equal(list.count, 4);
  return { full, empty: list.drafts.filter(d => d.empty === true).map(d => d.draftId) };
}
const openIds = async (ctx, patientId) => (await runDraftOperation("list", { patientId }, ctx)).drafts.map(d => d.draftId);

test("«Elimina los otros 3» y un «sí» suelto son órdenes de descartar; las negaciones y otros objetos no", () => {
  for (const t of ["Elimina los otros 3", "Elimínalos", "Borra los vacíos", "Descarta el borrador", "Descártalo", "Bórralos todos menos el primero"]) assert.equal(isBudgetDiscardRequest(t), true, t);
  for (const t of ["No elimines nada", "Elimina el presupuesto guardado", "¿Cómo elimino un borrador?", "Elimina la cita de mañana", "Borra la receta", "Espera, todavía no"]) assert.equal(isBudgetDiscardRequest(t), false, t);
  // Como la receta: la llamada de Niza basta (sin exigir la frase ni la transcripción); solo una negativa explícita la frena.
  // Con contenido, la herramienta sigue pidiendo el «sí» hablado atado a los borradores (confirmationId).
  assert.equal(budgetDiscardAuthorization({ text: "Si", approved: false, orderTurn: 4, turn: 5 }), "order");
  assert.equal(budgetDiscardAuthorization({ text: "", approved: false, orderTurn: null, turn: 5 }), "order");
  assert.equal(budgetDiscardAuthorization({ text: "Si", approved: true, orderTurn: null, turn: 5 }), "confirmed");
  assert.equal(budgetDiscardAuthorization({ text: "Elimina los otros 3", approved: false, orderTurn: null, turn: 5 }), "order");
  for (const t of ["No elimines nada", "No lo descartes", "Espera, todavía no", "Descártalo después"]) assert.equal(budgetDiscardAuthorization({ text: t, approved: false, orderTurn: null, turn: 5 }), null, t);
});

test("caso de la captura: con la orden se van los vacíos; el de contenido pide UN sí vinculado y luego se descarta; el elegido queda", async () => {
  const { mf, db, ctx } = await setup();
  try {
    const { full, empty } = await fichaDeLaCaptura(db, ctx);
    const [conservar, otro] = full;
    const args = { patientId: ANA, draftIds: [...empty, otro] };
    // Turno de la orden («Elimina los otros 3»): lo que el panel manda para Niza.
    const first = await runDraftOperation("discard", { ...args, contentNeedsConfirmation: true, confirmed: false }, ctx);
    assert.deepEqual(first.discardedDraftIds.sort(), [...empty].sort(), JSON.stringify(first));
    assert.equal(first.needsConfirmation, true);
    assert.deepEqual(first.pendingConfirmation.map(d => d.draftId), [otro]);
    assert.match(first.question, /Instalación de implante endoóseo/);
    assert.match(first.question, /745\.000/);
    assert.match(first.question, /Paciente Ficticia Uno/);
    assert.deepEqual((await openIds(ctx, ANA)).sort(), [conservar, otro].sort());
    // Una sola pregunta, atada a los borradores ya resueltos (lo que hace el panel con pendingConfirmation), no a los argumentos crudos.
    const exact = { patientId: first.patientId, draftIds: first.pendingConfirmation.map(d => d.draftId) };
    assert.deepEqual(exact, { patientId: ANA, draftIds: [otro] });
    const asked = askVoiceConfirmation("discard_budget_draft", exact, first.question);
    assert.equal(takeVoiceConfirmation("discard_budget_draft", { patientId: ANA, draftIds: [conservar], confirmationId: asked.confirmationId }), false, "ese sí no sirve para otro borrador");
    const again = askVoiceConfirmation("discard_budget_draft", exact, first.question);
    assert.equal(takeVoiceConfirmation("discard_budget_draft", { patientId: ANA, confirmationId: again.confirmationId }), false, "ni para una llamada sin los draftId exactos");
    const third = askVoiceConfirmation("discard_budget_draft", exact, first.question);
    assert.equal(takeVoiceConfirmation("discard_budget_draft", { ...exact, confirmationId: third.confirmationId }), true);
    const expectedDiscardVersions = JSON.stringify(first.pendingConfirmation.map(d => [d.draftId, d.revision]));
    const second = await runDraftOperation("discard", { ...exact, contentNeedsConfirmation: true, confirmed: true, expectedDiscardVersions }, ctx);
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.discarded, true);
    assert.deepEqual(second.discardedDraftIds, [otro]);
    assert.deepEqual(await openIds(ctx, ANA), [conservar], "queda exactamente el que se quiso conservar");
  } finally { await mf.dispose(); }
});

test("nunca toca un borrador de otra ficha: si uno no calza, no se descarta ninguno", async () => {
  const { mf, db, ctx } = await setup();
  try {
    const { empty } = await fichaDeLaCaptura(db, ctx);
    const ajeno = await runDraftOperation("create", { patientId: OTRA }, ctx);
    const r = await runDraftOperation("discard", { patientId: ANA, draftIds: [...empty, ajeno.draftId], contentNeedsConfirmation: true, confirmed: true }, ctx);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "patient_mismatch");
    assert.equal((await openIds(ctx, ANA)).length, 4);
    assert.deepEqual(await openIds(ctx, OTRA), [ajeno.draftId]);
    const sinFicha = await runDraftOperation("discard", { draftIds: empty }, ctx);
    assert.equal(sinFicha.reason, "patient_required");
  } finally { await mf.dispose(); }
});

test("el botón de la pantalla sigue descartando directo un borrador (sin marcas de Niza)", async () => {
  const { mf, ctx } = await setup();
  try {
    const d = await runDraftOperation("create", { patientId: ANA }, ctx);
    await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "add", row: implante, numbering: "fdi" }, ctx);
    const r = await runDraftOperation("discard", { draftId: d.draftId }, ctx);
    assert.equal(r.discarded, true);
    assert.equal(r.draftId, d.draftId);
  } finally { await mf.dispose(); }
});

test("no se acumulan vacíos: un presupuesto nuevo reutiliza el vacío y los vacíos no se ofrecen como opciones", async () => {
  const { mf, db, ctx } = await setup();
  try {
    const { full, empty } = await fichaDeLaCaptura(db, ctx);
    // «Necesito un presupuesto para…»: se pregunta solo entre los que tienen prestaciones.
    const choose = await runDraftOperation("create", { patientId: ANA }, ctx);
    assert.equal(choose.needsChoice, true);
    assert.deepEqual(choose.drafts.map(d => d.draftId).sort(), [...full].sort());
    // Los vacíos duplicados se cerraron: queda uno.
    const left = (await runDraftOperation("list", { patientId: ANA }, ctx)).drafts.filter(d => d.empty);
    assert.equal(left.length, 1);
    assert.ok(empty.includes(left[0].draftId));
    // «Uno nuevo»: reutiliza ese vacío, no crea otro.
    const nuevo = await runDraftOperation("create", { patientId: ANA, newDraft: true }, ctx);
    assert.equal(nuevo.reusedEmpty, true);
    assert.equal(nuevo.draftId, left[0].draftId);
    const again = await runDraftOperation("create", { patientId: ANA, newDraft: true }, ctx);
    assert.equal(again.draftId, left[0].draftId);
    assert.equal((await openIds(ctx, ANA)).length, 3);
    // Ficha sin borradores con prestaciones: retoma el vacío.
    const otra1 = await runDraftOperation("create", { patientId: OTRA }, ctx);
    const otra2 = await runDraftOperation("create", { patientId: OTRA }, ctx);
    assert.equal(otra2.draftId, otra1.draftId);
  } finally { await mf.dispose(); }
});

test("Niza recibe las reglas: descartar en el turno de la orden y confirmar la ficha una sola vez", () => {
  const text = nizaInstructions("todos", { vademecum: false, engines: false, mode: "pantalla" }, "");
  assert.match(text, /llama discard_budget_draft en ese mismo turno, sin preguntar tú antes/);
  assert.match(text, /Paciente confirmado una sola vez/);
  assert.match(text, /reutiliza el borrador vacío/);
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /budgetDiscardAuthorization\(\{text:utteranceRef\.current,approved:voiceApproved/);
  assert.match(panel, /contentNeedsConfirmation:true,confirmed:voiceApproved/);
  assert.match(panel, /askVoiceConfirmation\(item\.name,exact,result\.question,undefined,result\.pendingConfirmation\)/, "el sí se ata a los borradores resueltos");
  // Un presupuesto empezado a mano puede ocupar el borrador vacío reutilizado (no es un conflicto).
  assert.match(readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8"), /created\.resumed===true&&created\.reusedEmpty!==true/);
});

test("si otra pantalla editó un borrador después de preguntar, no descarta ninguno de los confirmados", async () => {
  const { mf, db, ctx } = await setup();
  try {
    const { full } = await fichaDeLaCaptura(db, ctx);
    const args = { patientId: ANA, draftIds: full, contentNeedsConfirmation: true };
    const offer = await runDraftOperation("discard", args, ctx);
    const expectedDiscardVersions = JSON.stringify(offer.pendingConfirmation.map(d => [d.draftId, d.revision]));
    const missing = await runDraftOperation("discard", { ...args, confirmed: true }, ctx);
    assert.equal(missing.discarded, false);
    const last = offer.pendingConfirmation.at(-1);
    const edit = await runDraftOperation("edit", { draftId: last.draftId, revision: last.revision, operation: "add", row: implante, numbering: "fdi" }, ctx);
    assert.equal(edit.ok, true);
    const stale = await runDraftOperation("discard", { ...args, confirmed: true, expectedDiscardVersions }, ctx);
    assert.equal(stale.discarded, false);
    assert.equal(stale.reason, "draft_changed");
    const current = await openIds(ctx, ANA);
    assert.ok(full.every(id => current.includes(id)));
  } finally { await mf.dispose(); }
});
