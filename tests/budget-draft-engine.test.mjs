import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runDraftOperation } from "../lib/budget-draft-service.ts";
import { decodeBudgetData, encodeBudgetData, budgetVersionData, normalizeBudgetItems, sameBudgetContents, withBudgetItemIds } from "../lib/budget-plans.ts";

// D1 local (Miniflare, la misma versión que Wrangler) con la migración real 0079. Datos ficticios, sin bindings de producción.
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");

async function setup() {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('drafts')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "drafts-" + crypto.randomUUID() } });
  const db = await mf.getD1Database("DB");
  await db.batch([
    "CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT,name TEXT)",
    "CREATE TABLE budgets(id INTEGER PRIMARY KEY AUTOINCREMENT,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,title TEXT NOT NULL,items TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,creation_request_id TEXT)",
    "CREATE UNIQUE INDEX budgets_owner_creation_request_idx ON budgets(owner_id,creation_request_id)",
    "CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER)",
    "INSERT INTO patients VALUES(1,'clinica-a','Ficha ficticia Uno'),(2,'clinica-a','Ficha ficticia Dos'),(3,'clinica-b','Ficha de otra clínica')",
  ].map(s => db.prepare(s)));
  const sql = readFileSync(new URL("../drizzle/0079_budget_drafts.sql", import.meta.url), "utf8").replace(/^--(?!>).*$/gm, "");
  await db.batch(sql.split("--> statement-breakpoint").map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  return { mf, db };
}

/** Imita addBudget/updateBudget/resolveBudgetCreation de /api/clinical: idempotente por clave, con relectura real. */
function clinic(db, space, faults = {}) {
  const calls = [];
  const persist = async input => {
    calls.push(input.action);
    if (input.action === "resolveBudgetCreation") {
      const row = await db.prepare("SELECT * FROM budgets WHERE owner_id=? AND creation_request_id=?").bind(space, input.creationRequestId).first();
      return { status: 200, body: row ? { creationStatus: "committed", budget: { id: row.id, patientId: row.patient_id } } : { creationStatus: "missing" } };
    }
    if (input.action === "addBudget") {
      const items = normalizeBudgetItems(input.items, input.allowUndefinedValues === true);
      if (!items) return { status: 400, body: { error: "Revisa las prestaciones." } };
      const prior = await db.prepare("SELECT * FROM budgets WHERE owner_id=? AND creation_request_id=?").bind(space, input.creationRequestId).first();
      if (prior) return { status: 200, body: { budget: { id: prior.id, patientId: prior.patient_id }, replayed: true } };
      const row = await db.prepare("INSERT INTO budgets(owner_id,patient_id,title,items,status,created_at,creation_request_id) VALUES(?,?,?,?,'Borrador','2026-12-19',?) RETURNING id,patient_id")
        .bind(space, input.patientId, input.title, encodeBudgetData(withBudgetItemIds(items), { isAlternative: false, parentBudgetId: null }), input.creationRequestId).first();
      if (faults.dropAfterCommit && !faults.dropped) { faults.dropped = true; throw new Error("conexión perdida tras guardar"); }
      return { status: 201, body: { budget: { id: row.id, patientId: row.patient_id } } };
    }
    if (input.action === "updateBudget") {
      const row = await db.prepare("SELECT * FROM budgets WHERE owner_id=? AND id=?").bind(space, input.budgetId).first();
      const data = decodeBudgetData(row.items);
      if (input.expectedBudgetVersion !== budgetVersionData({ title: row.title, status: row.status, ...data })) return { status: 409, body: { error: "El presupuesto cambió desde que lo abriste." } };
      await db.prepare("UPDATE budgets SET title=?,items=? WHERE id=?").bind(input.title, encodeBudgetData(withBudgetItemIds(normalizeBudgetItems(input.items, true)), data), row.id).run();
      return { status: 200, body: { budget: { id: row.id, patientId: row.patient_id } } };
    }
    return { status: 400, body: { error: "acción" } };
  };
  return { calls, persist };
}

function context(db, space, user, faults) {
  const { calls, persist } = clinic(db, space, faults);
  const readBudget = async id => {
    const row = await db.prepare("SELECT * FROM budgets WHERE owner_id=? AND id=?").bind(space, id).first();
    if (!row) return null;
    const data = decodeBudgetData(row.items);
    return { id: row.id, patientId: row.patient_id, title: row.title, items: data.items, parentBudgetId: data.parentBudgetId };
  };
  return { calls, ctx: {
    db, owner: { space, user }, persist, readBudget,
    patient: async id => db.prepare("SELECT id,name FROM patients WHERE owner_id=? AND id=?").bind(space, id).first(),
    budgetSource: async (patientId, id) => { const b = await readBudget(id); if (!b || b.patientId !== patientId) return null; const row = await db.prepare("SELECT status FROM budgets WHERE id=?").bind(id).first(); return { ...b, version: budgetVersionData({ title: b.title, status: row.status, items: b.items, isAlternative: false, parentBudgetId: null }), editable: true }; },
    hasPayments: async (p, b) => !!(await db.prepare("SELECT 1 FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?").bind(space, p, b).first()),
  } };
}
const count = async (db, sql = "SELECT COUNT(*) AS n FROM budgets") => (await db.prepare(sql).first()).n;
const resina46 = { label: "Resina compuesta", toothInput: "FDI 4.6", surfaces: ["oclusal", "mesial"], priceInput: "$85.000" };

test("Escenarios A/B/C/D: crear, editar desde otro canal y guardar verificado sin depender de la pantalla", async () => {
  const { mf, db } = await setup();
  try {
    const { ctx, calls } = context(db, "clinica-a", "dentista-1");
    const created = await runDraftOperation("create", { patientId: 1, channel: "voz" }, ctx);
    assert.equal(created.created, true); assert.equal(created.shown, false);
    // Otro canal (chat escrito) y otra «pantalla»: sin draftId, el motor encuentra el único borrador de la ficha.
    const read = await runDraftOperation("get", { patientId: 1 }, ctx);
    assert.equal(read.draftId, created.draftId);
    const added = await runDraftOperation("edit", { draftId: created.draftId, revision: read.revision, operation: "add", row: resina46, numbering: "chile" }, ctx);
    assert.equal(added.changed, true, JSON.stringify(added));
    assert.deepEqual(added.activeRow.teeth, [46]); assert.deepEqual(added.activeRow.surfaces, ["M", "O"]); assert.equal(added.activeRow.amount, 85000);
    // La misma orden repetida con la revisión vieja no duplica la fila.
    const replay = await runDraftOperation("edit", { draftId: created.draftId, revision: read.revision, operation: "add", row: resina46 }, ctx);
    assert.equal(replay.conflict, true); assert.equal(replay.current.items.length, 1);
    // Guardar por voz sin revisión (la orden «guárdalo» basta) desde «Inicio»: sin formulario abierto.
    const saved = await runDraftOperation("save", {}, ctx);
    assert.equal(saved.saved, true, JSON.stringify(saved)); assert.equal(saved.verified, true); assert.equal(saved.totals.total, 85000);
    const row = await db.prepare("SELECT * FROM budgets WHERE id=?").bind(saved.budgetId).first();
    assert.equal(row.patient_id, 1); assert.deepEqual(decodeBudgetData(row.items).items[0].surfaces, ["M", "O"]);
    assert.equal(await count(db), 1);
    // «Guárdalo» otra vez: idempotente, mismo folio, sin llamar de nuevo a addBudget.
    const again = await runDraftOperation("save", { draftId: created.draftId }, ctx);
    assert.equal(again.budgetId, saved.budgetId); assert.equal(again.alreadySaved, true);
    assert.ok(saved.message.includes("Presupuesto número " + saved.budgetId + " guardado"));
    assert.doesNotMatch(again.message, /Presupuesto número|folio \d+/i);
    assert.equal(calls.filter(c => c === "addBudget").length, 1); assert.equal(await count(db), 1);
    const status = await runDraftOperation("status", {}, ctx);
    assert.equal(status.context.savedBudgetId, saved.budgetId); assert.equal(status.openDrafts.length, 0);
  } finally { await mf.dispose(); }
});

test("un folio modificado después de guardar no se declara verificado al repetir", async () => {
  const { mf, db } = await setup();
  try {
    const { ctx, calls } = context(db, "clinica-a", "dentista-1");
    const draft = await runDraftOperation("create", { patientId: 1 }, ctx);
    await runDraftOperation("edit", { draftId: draft.draftId, revision: draft.revision, operation: "add", row: resina46 }, ctx);
    const saved = await runDraftOperation("save", { draftId: draft.draftId }, ctx);
    assert.equal(saved.verified, true);
    await db.prepare("UPDATE budgets SET title='Folio modificado' WHERE id=?").bind(saved.budgetId).run();
    const retry = await runDraftOperation("save", { draftId: draft.draftId }, ctx);
    assert.equal(retry.saved, true);
    assert.equal(retry.verified, false);
    assert.equal(retry.modifiedAfterSave, true);
    assert.equal(retry.budgetId, saved.budgetId);
    assert.equal(calls.filter(c => c === "addBudget").length, 1);
    assert.equal(await count(db), 1);
    const row = await db.prepare("SELECT * FROM budgets WHERE id=?").bind(saved.budgetId).first();
    const data = decodeBudgetData(row.items);
    const changedItems = data.items.map(item => ({...item, amount: item.amount + 1000 * (item.quantity ?? 1), ...(item.unitPrice === undefined ? {} : {unitPrice: item.unitPrice + 1000})}));
    await db.prepare("UPDATE budgets SET title=?,items=? WHERE id=?")
      .bind(draft.title, encodeBudgetData(changedItems, data), saved.budgetId).run();
    const repriced = await runDraftOperation("save", { draftId: draft.draftId }, ctx);
    assert.equal(repriced.verified, false);
    assert.equal(repriced.modifiedAfterSave, true);
    assert.equal(await count(db), 1);
  } finally { await mf.dispose(); }
});

test("Escenarios E/I: conexión perdida justo después de guardar → un único folio al repetir", async () => {
  const { mf, db } = await setup();
  try {
    const faults = { dropAfterCommit: true };
    const { ctx, calls } = context(db, "clinica-a", "dentista-1", faults);
    const d = await runDraftOperation("create", { patientId: 2 }, ctx);
    await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "add", row: resina46, numbering: "chile" }, ctx);
    const lost = await runDraftOperation("save", { draftId: d.draftId }, ctx);
    assert.equal(lost.uncertain, true); assert.equal(lost.saved, false);
    assert.equal(await count(db), 1, "el folio sí se creó en el servidor");
    // Borrador bloqueado para editar hasta comprobar: no se pierde ni se duplica.
    const blocked = await runDraftOperation("edit", { draftId: d.draftId, revision: "9", operation: "title", title: "X" }, ctx);
    assert.match(blocked.reason, /locked_uncertain/);
    // Sesión nueva de GPT-Live / app recargada: otro contexto, misma base.
    const fresh = context(db, "clinica-a", "dentista-1").ctx;
    const listed = await runDraftOperation("list", { patientId: 2 }, fresh);
    assert.equal(listed.drafts[0].status, "uncertain");
    const retried = await runDraftOperation("save", { patientId: 2 }, fresh);
    assert.equal(retried.verified, true, JSON.stringify(retried)); assert.equal(retried.replayed, true);
    assert.equal(await count(db), 1);
    assert.equal(calls.filter(c => c === "addBudget").length, 1);
  } finally { await mf.dispose(); }
});

test("Escenario J: otro profesional, otra clínica u otra ficha no ven ni guardan el borrador", async () => {
  const { mf, db } = await setup();
  try {
    const mine = context(db, "clinica-a", "dentista-1").ctx;
    const d = await runDraftOperation("create", { patientId: 1 }, mine);
    const colleague = context(db, "clinica-a", "dentista-2").ctx;
    assert.equal((await runDraftOperation("get", { draftId: d.draftId }, colleague)).reason, "draft_not_found");
    const otherClinic = context(db, "clinica-b", "dentista-1").ctx;
    assert.equal((await runDraftOperation("save", { draftId: d.draftId }, otherClinic)).reason, "draft_not_found");
    assert.equal((await runDraftOperation("create", { patientId: 1 }, otherClinic)).reason, "patient_unavailable");
    assert.equal((await runDraftOperation("get", { draftId: d.draftId, patientId: 2 }, mine)).reason, "patient_mismatch");
    assert.equal(await count(db), 0);
  } finally { await mf.dispose(); }
});

test("Escenario K: varios borradores → pide aclarar, nunca elige al azar; descartar exige orden", async () => {
  const { mf, db } = await setup();
  try {
    const { ctx } = context(db, "clinica-a", "dentista-1");
    const a = await runDraftOperation("create", { patientId: 1, title: "Plan A" }, ctx);
    const resumed = await runDraftOperation("create", { patientId: 1 }, ctx);
    assert.equal(resumed.resumed, true); assert.equal(resumed.draftId, a.draftId);
    const b = await runDraftOperation("create", { patientId: 1, title: "Plan B", newDraft: true }, ctx);
    assert.notEqual(b.draftId, a.draftId);
    await runDraftOperation("create", { patientId: 2, title: "Otro paciente" }, ctx);
    const ask = await runDraftOperation("get", { patientId: 1 }, ctx);
    assert.equal(ask.needsChoice, true); assert.equal(ask.drafts.length, 2); assert.ok(ask.drafts.every(x => x.patientName === "Ficha ficticia Uno"));
    assert.equal((await runDraftOperation("save", {}, ctx)).needsChoice, true);
    const discarded = await runDraftOperation("discard", { draftId: b.draftId }, ctx);
    assert.equal(discarded.discarded, true);
    assert.equal((await runDraftOperation("get", { patientId: 1 }, ctx)).draftId, a.draftId);
  } finally { await mf.dispose(); }
});

test("Escenario L: editar un presupuesto guardado respeta su versión y sus abonos", async () => {
  const { mf, db } = await setup();
  try {
    const { ctx } = context(db, "clinica-a", "dentista-1");
    const items = withBudgetItemIds(normalizeBudgetItems([{ label: "Corona ficticia", amount: 300000, unitPrice: 300000, quantity: 1, phase: "Fase 1" }, { label: "Destartraje", amount: 40000, unitPrice: 40000, quantity: 1, phase: "Fase 1" }], true));
    const row = await db.prepare("INSERT INTO budgets(owner_id,patient_id,title,items,status,created_at) VALUES('clinica-a',1,'Plan guardado',?,'Borrador','2026-12-01') RETURNING id").bind(encodeBudgetData(items, { isAlternative: false, parentBudgetId: null })).first();
    await db.prepare("INSERT INTO payments VALUES(1,'clinica-a',1,?,50000)").bind(row.id).run();
    const d = await runDraftOperation("create", { patientId: 1, budgetId: row.id }, ctx);
    assert.equal(d.budgetId, row.id); assert.equal(d.items.length, 2);
    assert.equal((await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "remove", index: 1 }, ctx)).reason, "has_payments");
    const priced = await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "update", index: 1, row: { unitPrice: 45000 } }, ctx);
    assert.equal(priced.changed, true);
    // Alguien cambió el folio desde otro equipo: el guardado no lo pisa.
    await db.prepare("UPDATE budgets SET title='Cambiado en otro equipo' WHERE id=?").bind(row.id).run();
    // Se detecta antes de escribir (versión del folio distinta) y el borrador se conserva intacto.
    const stale = await runDraftOperation("save", { draftId: d.draftId }, ctx);
    assert.equal(stale.saved, false); assert.equal(stale.reason, "source_changed");
    assert.equal((await runDraftOperation("get", { draftId: d.draftId }, ctx)).status, "editing", "el borrador se conserva");
    // Reabrir el folio no devuelve en silencio el borrador viejo: avisa que el folio cambió.
    const again = await runDraftOperation("create", { patientId: 1, budgetId: row.id }, ctx);
    assert.equal(again.sourceChanged, true); assert.equal(again.draftId, d.draftId);
    assert.equal((await runDraftOperation("discard", { draftId: d.draftId }, ctx)).discarded, true);
    // Sin ediciones propias, el borrador se pone al día solo con la versión vigente.
    const fresh = await runDraftOperation("create", { patientId: 1, budgetId: row.id }, ctx);
    await db.prepare("UPDATE budgets SET title='Cambiado otra vez' WHERE id=?").bind(row.id).run();
    const refreshed = await runDraftOperation("create", { patientId: 1, budgetId: row.id }, ctx);
    assert.equal(refreshed.refreshed, true); assert.equal(refreshed.draftId, fresh.draftId); assert.equal(refreshed.title, "Cambiado otra vez");
    assert.equal(await count(db), 1);
  } finally { await mf.dispose(); }
});

test("Revisión: guardados simultáneos, folio cambiado o archivado tras un corte, y ficha eliminada", async () => {
  const { mf, db } = await setup();
  try {
    const faults = { dropAfterCommit: true };
    const { ctx } = context(db, "clinica-a", "dentista-1", faults);
    const d = await runDraftOperation("create", { patientId: 1 }, ctx);
    const e = await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "add", row: resina46 }, ctx);
    // Un guardado en curso (dentro de su plazo) no se reanuda en paralelo.
    await db.prepare("UPDATE budget_drafts SET status='saving',operation_id='op-en-curso',updated_at=? WHERE id=?").bind(new Date().toISOString(), d.draftId).run();
    const busy = await runDraftOperation("save", { draftId: d.draftId, revision: e.revision }, ctx);
    assert.equal(busy.pending, true); assert.equal(await count(db), 0);
    // Vencido el plazo, se comprueba con la misma clave y se guarda una sola vez (aunque la respuesta se pierda).
    await db.prepare("UPDATE budget_drafts SET updated_at='2026-01-01T00:00:00.000Z' WHERE id=?").bind(d.draftId).run();
    const cut = await runDraftOperation("save", { draftId: d.draftId }, ctx);
    assert.equal(cut.uncertain, true); assert.equal(await count(db), 1);
    // Antes de reintentar, alguien cambia el folio: el borrador se cierra enlazado a él y no se crea otro.
    await db.prepare("UPDATE budgets SET title='Editado a mano' WHERE creation_request_id='op-en-curso'").run();
    const linked = await runDraftOperation("save", { draftId: d.draftId }, ctx);
    assert.equal(linked.saved, true); assert.equal(linked.modifiedAfterSave, true); assert.equal(await count(db), 1);
    assert.equal((await runDraftOperation("get", { draftId: d.draftId }, ctx)).status, "saved");
    assert.equal((await runDraftOperation("save", { draftId: d.draftId }, ctx)).budgetId, linked.budgetId); assert.equal(await count(db), 1);

    // Folio creado y luego archivado: «guárdalo» otra vez nunca crea uno nuevo.
    const b = await runDraftOperation("create", { patientId: 2 }, ctx);
    await runDraftOperation("edit", { draftId: b.draftId, revision: b.revision, operation: "add", row: resina46 }, ctx);
    await db.prepare("UPDATE budget_drafts SET status='uncertain',operation_id='op-archivada' WHERE id=?").bind(b.draftId).run();
    const persist = ctx.persist;
    ctx.persist = async input => input.action === "resolveBudgetCreation" ? { status: 200, body: { creationStatus: "archived", budgetId: 999 } } : persist(input);
    const archived = await runDraftOperation("save", { draftId: b.draftId }, ctx);
    assert.equal(archived.saved, true); assert.equal(archived.verified, false); assert.equal(archived.budgetId, 999);
    ctx.persist = persist;
    const before = await count(db);
    const retry = await runDraftOperation("save", { draftId: b.draftId }, ctx);
    assert.equal(retry.verified, false); assert.equal(await count(db), before, "sin folio nuevo");

    // Ficha eliminada: su borrador no estorba al elegir y se puede descartar.
    const orphan = await runDraftOperation("create", { patientId: 2, newDraft: true }, ctx);
    const keep = await runDraftOperation("create", { patientId: 1, newDraft: true }, ctx);
    await db.prepare("DELETE FROM patients WHERE id=2").run();
    assert.equal((await runDraftOperation("get", {}, ctx)).draftId, keep.draftId);
    assert.equal((await runDraftOperation("discard", { draftId: orphan.draftId }, ctx)).discarded, true);
  } finally { await mf.dispose(); }
});

test("Precio faltante: pregunta solo por eso y guarda sin precio únicamente si se autoriza", async () => {
  const { mf, db } = await setup();
  try {
    const { ctx } = context(db, "clinica-a", "dentista-1");
    const d = await runDraftOperation("create", { patientId: 1 }, ctx);
    const e = await runDraftOperation("edit", { draftId: d.draftId, revision: d.revision, operation: "add", row: { label: "Endodoncia molar", toothInput: "FDI 3.6" } }, ctx);
    assert.deepEqual(e.missingPrices, [{ index: 0, label: "Endodoncia molar" }]);
    const ask = await runDraftOperation("save", { draftId: d.draftId }, ctx);
    assert.equal(ask.needsPriceDecision, true); assert.equal(await count(db), 0);
    const ok = await runDraftOperation("save", { draftId: d.draftId, allowUndefinedValues: true }, ctx);
    assert.equal(ok.verified, true);
    const saved = await db.prepare("SELECT items FROM budgets WHERE id=?").bind(ok.budgetId).first();
    assert.ok(sameBudgetContents(decodeBudgetData(saved.items).items, e.items.map(({ index: _i, ...item }) => item)));
  } finally { await mf.dispose(); }
});

import {runBudgetSave} from "../lib/niza-budget-save.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {parseBatch} from "../lib/niza-operation-input.ts";
import {budgetDiagnosticText} from "../lib/niza-budget-diagnostic.ts";
import {initial} from "../lib/niza-operation-report.ts";
import {recordOperations,operationReport} from "../app/niza-operations-db.ts";

test("Niza → motor → Centro en D1 local: borrador vacío y rechazo clínico sin crear folios",async()=>{
  const {mf,db}=await setup();
  try{
    const sql=readFileSync(new URL("../drizzle/0083_niza_operations.sql",import.meta.url),"utf8");
    await db.batch(sql.split("--> statement-breakpoint").map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
    const {ctx}=context(db,"clinica-a","dentista-1");
    const events=[];
    const monitor=new ClinicalMonitor(e=>events.push(e));
    const rejection="El espacio de origen no coincide. Actualiza la ficha antes de guardar.";
    let attempts=0;
    ctx.persist=async input=>{
      assert.equal(input.action,"addBudget");
      attempts++;
      return {status:409,body:{error:rejection}};
    };
    const handler=(name,args,approved)=>{
      if(name==="get_budget_draft")return runDraftOperation("get",args,ctx);
      assert.equal(name,"save_budget_draft");
      assert.equal(approved,true);
      return runDraftOperation("save",args,ctx);
    };
    const created=await runDraftOperation("create",{patientId:1,channel:"voz"},ctx);
    const draftId=created.draftId;
    const save=()=>runBudgetSave({text:()=>"Guárdalo",supplied:{draftId},activePatient:1,handler,current:()=>true,
      confirmed:false,trustModelCall:true,offerConfirmation:()=>assert.fail("orden explícita")});
    async function verify(mode,tool,run,expected){
      const measure=monitor.begin(tool,mode,performance.now(),()=>[],1,{save:true});
      const outcome=await run();
      measure.finish(JSON.stringify(outcome));
      assert.equal(outcome.saved,false);
      assert.equal(outcome.message.replace(/ El borrador se conserva sin cambios\.$/u,""),expected);
      assert.equal(outcome.ok,false,JSON.stringify(outcome));
      const event=events.at(-1);
      assert.equal(event.result,"failed");
      const request=new Request("https://example.test/api/live/operations",{method:"POST",
        headers:{origin:"https://example.test","content-type":"application/json"},body:JSON.stringify([event])});
      const batch=await parseBatch(request);
      assert.equal(batch.length,1);
      await recordOperations(db,batch);
      const report=await operationReport(db,initial,Date.now());
      const row=report.recent.find(v=>v.id===event.id);
      assert.equal(row.mode,mode);
      assert.equal(row.tool,tool);
      assert.equal(budgetDiagnosticText(row.points.find(p=>p.budgetDiagnostic).budgetDiagnostic),expected);
      assert.doesNotMatch(JSON.stringify(row),/Ficha ficticia|Resina compuesta/);
      assert.equal(await count(db),0);
    }
    await verify("hands","save_budget_draft",save,"Prestación 1: falta el nombre de la prestación.");
    assert.equal(attempts,0);
    const edit=await runDraftOperation("edit",{draftId,revision:created.revision,operation:"add",row:resina46},ctx);
    assert.equal(edit.ok,true);
    await verify("text","save_budget_draft",save,rejection);
    await verify("hands","make_budget",()=>runDraftOperation("compose",{patientId:1,draftId,target:"en_curso",save:true},ctx),rejection);
    assert.equal(attempts,2);
    assert.equal((await runDraftOperation("get",{draftId},ctx)).items.length,1);
  }finally{await mf.dispose();}
});

test("edición conjunta en D1: una revisión para todo el plan, sin cambios parciales, cruce de ficha ni guardado",async()=>{
  const {mf,db}=await setup();
  try{
    const {ctx,calls}=context(db,"clinica-a","dentista-1");
    const base=await runDraftOperation("compose",{patientId:1,target:"nuevo",items:[
      {treatment:"Control",price:"60 mil"},{treatment:"Consulta",price:"40 mil"}],numbering:"fdi"},ctx);
    const target={patientId:1,draftId:base.draftId};
    const read=()=>runDraftOperation("get",target,ctx);
    const before=await read();
    const body={...target,revision:base.revision,operation:"batch",channel:"niza",title:"Plan actualizado",notes:"Prueba",
      changes:[{index:0,row:{unitPrice:75000,phase:"Etapa 2"}},{index:1,row:{quantity:2,discountPercent:10}}]};
    ctx.requireTariff=true;
    for(const change of [{patientId:2},{draftId:undefined},{patientId:undefined},{save:true},{revision:"0"},
      {changes:[body.changes[0],{index:1,row:{quantity:-2}}]},{changes:[body.changes[0],{index:1,row:{label:"No asignada"}}]}]){
      const rejected=await runDraftOperation("edit",{...body,...change},ctx);
      assert.equal(rejected.ok,false,JSON.stringify(rejected));
      assert.equal((await read()).revision,before.revision);
    }
    const foreign=context(db,"clinica-a","dentista-2");
    assert.equal((await runDraftOperation("edit",body,foreign.ctx)).ok,false);
    const result=await runDraftOperation("edit",body,ctx);
    assert.ok(result.batchVerified&&result.priceVerified&&!result.saved,JSON.stringify(result));
    const repeat=await runDraftOperation("edit",body,ctx);
    assert.equal(repeat.reason,"stale_revision");
    const after=await read();
    assert.equal(Number(after.revision),Number(before.revision)+1);
    assert.deepEqual(after.items.map(r=>r.itemId),before.items.map(r=>r.itemId));
    assert.deepEqual(after.items.map(r=>r.amount),[75000,80000]);
    assert.equal(after.items[1].discountPercent,10);
    assert.equal(after.notes,body.notes);assert.equal(after.title,body.title);
    assert.equal(await count(db),0);assert.deepEqual(calls,[]);
  }finally{await mf.dispose();}
});
