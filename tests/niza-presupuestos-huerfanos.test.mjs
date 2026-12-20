import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runDraftOperation } from "../lib/budget-draft-service.ts";
import { PATIENT_RESET_STEPS } from "../lib/developer-reset-patient.ts";
import { decodeBudgetData, encodeBudgetData, budgetVersionData, normalizeBudgetItems, withBudgetItemIds } from "../lib/budget-plans.ts";

// Caso de Luis (20-dic-2026): la ficha no tiene presupuestos («Aún no hay planes de tratamiento»), pero Niza seguía
// «recordando» presupuestos y borradores viejos que ya no existen y no podía mostrarlos. D1 local, datos ficticios.
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");
const SPACE = "clinica-ficticia", USER = "dentista-ficticio", PATIENT = 7;

async function setup() {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('x')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "huerfanos-" + crypto.randomUUID() } });
  const db = await mf.getD1Database("DB");
  await db.batch([
    "CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT,name TEXT)",
    "CREATE TABLE budgets(id INTEGER PRIMARY KEY AUTOINCREMENT,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,title TEXT NOT NULL,items TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,creation_request_id TEXT)",
    "CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER)",
    `INSERT INTO patients VALUES(${PATIENT},'${SPACE}','Paciente Ficticia Prueba')`,
  ].map(s => db.prepare(s)));
  const sql = readFileSync(new URL("../drizzle/0079_budget_drafts.sql", import.meta.url), "utf8").replace(/^--(?!>).*$/gm, "");
  await db.batch(sql.split("--> statement-breakpoint").map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  return { mf, db };
}

function ctxOf(db) {
  const readBudget = async id => {
    const row = await db.prepare("SELECT * FROM budgets WHERE owner_id=? AND id=?").bind(SPACE, id).first();
    if (!row) return null;
    const data = decodeBudgetData(row.items);
    return { id: row.id, patientId: row.patient_id, title: row.title, items: data.items, parentBudgetId: data.parentBudgetId };
  };
  return {
    db, owner: { space: SPACE, user: USER }, readBudget,
    persist: async input => {
      if (input.action !== "addBudget") return { status: 200, body: { creationStatus: "missing" } };
      const items = normalizeBudgetItems(input.items, true);
      const row = await db.prepare("INSERT INTO budgets(owner_id,patient_id,title,items,status,created_at,creation_request_id) VALUES(?,?,?,?,'Borrador','2026-12-19',?) RETURNING id,patient_id")
        .bind(SPACE, input.patientId, input.title, encodeBudgetData(withBudgetItemIds(items), { isAlternative: false, parentBudgetId: null }), input.creationRequestId).first();
      return { status: 201, body: { budget: { id: row.id, patientId: row.patient_id } } };
    },
    patient: async id => db.prepare("SELECT id,name FROM patients WHERE owner_id=? AND id=?").bind(SPACE, id).first(),
    budgetSource: async (patientId, id) => {
      const b = await readBudget(id);
      if (!b || b.patientId !== patientId) return null;
      const row = await db.prepare("SELECT status FROM budgets WHERE id=?").bind(id).first();
      return { ...b, version: budgetVersionData({ title: b.title, status: row.status, items: b.items, isAlternative: false, parentBudgetId: null }), editable: true };
    },
    hasPayments: async () => false,
  };
}
const resina = { label: "Resina compuesta", toothInput: "FDI 4.6", surfaces: ["oclusal"], priceInput: "$85.000" };

/** Deja la ficha como en la captura: un folio guardado y luego editado por voz, y después todo borrado. */
async function oldHistory(db, ctx) {
  const fresh = await runDraftOperation("create", { patientId: PATIENT }, ctx);
  await runDraftOperation("edit", { draftId: fresh.draftId, revision: fresh.revision, operation: "add", row: resina, numbering: "chile" }, ctx);
  const saved = await runDraftOperation("save", { draftId: fresh.draftId }, ctx);
  assert.equal(saved.verified, true, JSON.stringify(saved));
  // «Editar presupuesto» por voz: borrador abierto sobre el folio guardado (actividad reciente de la captura).
  const editing = await runDraftOperation("create", { patientId: PATIENT, budgetId: saved.budgetId }, ctx);
  assert.equal(editing.ok, true, JSON.stringify(editing));
  await runDraftOperation("remember", { patientId: PATIENT, budgetId: saved.budgetId, operation: "preview_budget_pdf" }, ctx);
  // El folio desaparece fuera de Niza (papelera o «Limpiar ficha»): la ficha queda sin presupuestos.
  await db.prepare("DELETE FROM budgets WHERE owner_id=? AND patient_id=?").bind(SPACE, PATIENT).run();
  return { budgetId: saved.budgetId, editingDraftId: editing.draftId };
}

test("Niza no presenta como activos borradores ni folios que ya no existen", async () => {
  const { mf, db } = await setup();
  try {
    const ctx = ctxOf(db);
    const { budgetId, editingDraftId } = await oldHistory(db, ctx);

    const status = await runDraftOperation("status", { patientId: PATIENT }, ctx);
    assert.deepEqual(status.openDrafts, [], "el borrador del folio borrado no es un borrador activo");
    assert.deepEqual(status.recentlySaved, [], "un folio que ya no está no es «último guardado»");
    assert.equal(status.context.viewedBudgetId, undefined, "la memoria operativa olvida el folio borrado");
    assert.equal(status.context.savedBudgetId, undefined);
    assert.equal(status.context.draftId, undefined);
    assert.equal(status.orphanedDrafts, 1);
    assert.match(status.message, /no los menciones/);

    // La limpieza de la memoria queda escrita: otra sesión (voz o texto) tampoco los recuerda.
    const stored = JSON.parse((await db.prepare("SELECT state FROM budget_operation_context").first()).state);
    assert.equal(stored.viewedBudgetId, undefined); assert.equal(stored.savedBudgetId, undefined);

    const listed = await runDraftOperation("list", { patientId: PATIENT }, ctx);
    assert.equal(listed.count, 0); assert.equal(listed.orphanedDrafts, 1);

    // «Muéstrame el presupuesto» sin draftId: no hay nada que mostrar, y lo dice en vez de intentar abrir un fantasma.
    const shown = await runDraftOperation("get", { patientId: PATIENT }, ctx);
    assert.equal(shown.ok, false); assert.equal(shown.reason, "no_open_draft");

    // Con el draftId viejo que Niza recordaba: explica que su folio ya no existe.
    const byId = await runDraftOperation("get", { draftId: editingDraftId }, ctx);
    assert.equal(byId.reason, "budget_gone"); assert.equal(byId.budgetId, budgetId);
    assert.match(byId.message, /ya no existe/);

    // Nada se descartó solo: el borrador sigue en la base y descartarlo exige orden expresa.
    assert.equal((await db.prepare("SELECT status FROM budget_drafts WHERE id=?").bind(editingDraftId).first()).status, "editing");
    const discarded = await runDraftOperation("discard", { draftId: editingDraftId }, ctx);
    assert.equal(discarded.discarded, true);

    // Un presupuesto nuevo empieza limpio, sin arrastrar el viejo.
    const fresh = await runDraftOperation("create", { patientId: PATIENT }, ctx);
    assert.equal(fresh.created, true, JSON.stringify(fresh));
  } finally { await mf.dispose(); }
});

test("Un borrador nuevo sin guardar (válido) se sigue ofreciendo y no se toca", async () => {
  const { mf, db } = await setup();
  try {
    const ctx = ctxOf(db);
    await oldHistory(db, ctx);
    const valid = await runDraftOperation("create", { patientId: PATIENT, newDraft: true }, ctx);
    const status = await runDraftOperation("status", { patientId: PATIENT }, ctx);
    assert.deepEqual(status.openDrafts.map(d => d.draftId), [valid.draftId]);
    const got = await runDraftOperation("get", { patientId: PATIENT }, ctx);
    assert.equal(got.draftId, valid.draftId, "sin draftId elige el único válido, no el huérfano");
  } finally { await mf.dispose(); }
});

test("Si el folio vuelve (papelera restaurada), su borrador reaparece", async () => {
  const { mf, db } = await setup();
  try {
    const ctx = ctxOf(db);
    const fresh = await runDraftOperation("create", { patientId: PATIENT }, ctx);
    await runDraftOperation("edit", { draftId: fresh.draftId, revision: fresh.revision, operation: "add", row: resina, numbering: "chile" }, ctx);
    const saved = await runDraftOperation("save", { draftId: fresh.draftId }, ctx);
    const editing = await runDraftOperation("create", { patientId: PATIENT, budgetId: saved.budgetId }, ctx);
    const row = await db.prepare("SELECT * FROM budgets WHERE id=?").bind(saved.budgetId).first();
    await db.prepare("DELETE FROM budgets WHERE id=?").bind(saved.budgetId).run();
    assert.equal((await runDraftOperation("list", { patientId: PATIENT }, ctx)).count, 0);
    await db.prepare("INSERT INTO budgets(id,owner_id,patient_id,title,items,status,created_at) VALUES(?,?,?,?,?,?,?)").bind(row.id, row.owner_id, row.patient_id, row.title, row.items, row.status, row.created_at).run();
    const back = await runDraftOperation("list", { patientId: PATIENT }, ctx);
    assert.deepEqual(back.drafts.map(d => d.draftId), [editing.draftId]);
  } finally { await mf.dispose(); }
});

test("«Limpiar ficha (pruebas)» también borra los borradores y la memoria de presupuestos de esa ficha", async () => {
  const { mf, db } = await setup();
  try {
    const ctx = ctxOf(db);
    await oldHistory(db, ctx);
    await runDraftOperation("create", { patientId: PATIENT, newDraft: true }, ctx);
    // Memoria de otro paciente (no se toca) y una fila con estado corrupto (no rompe la limpieza).
    await db.prepare("INSERT INTO budget_operation_context VALUES(?,?,?,?)").bind(SPACE, "otro-dentista", JSON.stringify({ patientId: 99 }), "2026-12-19").run();
    await db.prepare("INSERT INTO budget_operation_context VALUES(?,?,?,?)").bind(SPACE, "tercero", "{roto", "2026-12-19").run();
    for (const step of PATIENT_RESET_STEPS.filter(s => s.table.startsWith("budget_drafts") || s.table === "budget_operation_context"))
      await db.prepare(step.sql).bind(SPACE, PATIENT).run();
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM budget_drafts").first()).n, 0);
    const left = (await db.prepare("SELECT user_id FROM budget_operation_context ORDER BY user_id").all()).results.map(r => r.user_id);
    assert.deepEqual(left, ["otro-dentista", "tercero"]);
  } finally { await mf.dispose(); }
});

test("La pestaña Presupuestos muestra los borradores sin guardar y Niza verifica antes de afirmar", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<BudgetOpenDrafts key=\{patient\.id\} patientId=\{patient\.id\}/);
  assert.match(page, /draft\.reason==="budget_gone"/);
  const list = readFileSync(new URL("../components/budget-open-drafts.tsx", import.meta.url), "utf8");
  assert.match(list, /draftRequest\("list", \{ patientId \}\)/);
  assert.match(list, /<AlertDialog open=\{confirmId === draft\.draftId\}/, "cada borrador tiene su confirmación");
  assert.match(list, /<AlertDialogCancel/, "el profesional puede cancelar");
  assert.match(list, /<AlertDialogAction[^\n]*void discard\(draft\)/, "solo la acción confirmada descarta");
  assert.doesNotMatch(list, /window\.confirm/, "el diálogo nativo bloquea la voz");
  const rules = readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8");
  assert.match(rules, /no prueba que existan/);
  assert.match(rules, /reason=budget_gone son restos eliminados/);
});
