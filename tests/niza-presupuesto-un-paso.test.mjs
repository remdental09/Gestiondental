import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { applyOneStep, matchTariff, orderNumbering, similarTariffs } from "../lib/budget-one-step.ts";
import { spokenPesos } from "../lib/live-budget.ts";
import { acceptsUndefinedValues } from "../lib/niza-budget-presentation.ts";
import { runDraftOperation } from "../lib/budget-draft-service.ts";
import { PRESTACIONES, prestacionLabel } from "../lib/prestaciones-catalog.ts";
import { effectiveTariffUnit } from "../lib/arancel-smart.ts";
import { inEngine } from "../lib/niza-engines.ts";

const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");

// Arancel real del catálogo con algunos valores ficticios y una prestación propia.
const PRICES = { "5005018": 55000, "5005017": 45000, "5003001": 40000, "5001030": 35000 };
const tariffs = [...PRESTACIONES.map(p => ({ key: "catalog:" + p.code, label: prestacionLabel(p.name), original: p.name, group: p.group, price: PRICES[p.code] ?? null, unit: effectiveTariffUnit(p.name), favorite: false })),
  { key: "custom:7", label: "Carilla de porcelana", original: "Carilla de porcelana", group: "Rehabilitación", price: 290000, unit: "pieza", favorite: true }];
const apply = (items, current = [], extra = {}) => applyOneStep(current, items, { tariffs, numbering: "fdi", ...extra });

test("montos como se dicen en Chile; lo dudoso no se adivina", () => {
  for (const [said, pesos] of [["250 mil", 250000], ["$250.000", 250000], ["300 lucas", 300000], ["1,2 millones", 1200000], ["un millón", 1000000], ["un millón 200 mil", 1200000], ["un millón y medio", 1500000], ["45000", 45000], ["80 mil cada una", 80000], ["37,5 mil", 37500]])
    assert.equal(spokenPesos(said), pesos, said);
  for (const said of ["45", "250 o 300 mil", "caro", "1.5"]) assert.equal(spokenPesos(said), null, said);
});

test("encuentra el arancel con las palabras del dentista y no confunde parecidos", () => {
  assert.equal(matchTariff("resina dos caras", 36, 0, tariffs)?.key, "catalog:5005018");
  assert.equal(matchTariff("carilla de porcelana", 11, 0, tariffs)?.key, "custom:7");
  assert.equal(matchTariff("tratamiento de conducto", 36, 0, tariffs), null, "no es una desobturación");
  assert.equal(matchTariff("implante con corona", 36, 0, tariffs)?.label.includes("Reparacion") ?? false, false);
  assert.ok(similarTariffs("corona de zirconio", tariffs).length);
  assert.deepEqual(similarTariffs("qwerty", tariffs), []);
});

test("varias prestaciones juntas: piezas, zonas y valores en una pasada", () => {
  const r = apply([
    { treatment: "corona de zirconio", where: "3.6", price: "350 mil" },
    { treatment: "resina dos caras", where: "1.4 y 1.5" },
    { treatment: "destartraje", where: "boca completa" },
    { treatment: "puente de porcelana", where: "del 24 al 26", price: "900 mil" },
  ]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.items.map(i => [i.zone ?? i.teeth, i.amount]), [[[36], 350000], [[14], 55000], [[15], 55000], ["perm:boca", 35000], [[24, 25, 26], 900000]]);
  assert.match(r.items[0].label, /zirconio/i, "conserva el material dicho");
});

test("numeración: manda la preferencia salvo que la pieza solo exista en la otra", () => {
  assert.deepEqual(orderNumbering(["36"], "chile"), ["fdi"]);
  assert.deepEqual(orderNumbering(["30"], "fdi"), ["chile"]);
  assert.deepEqual(orderNumbering(["12"], "chile"), ["chile"]);
  assert.deepEqual(orderNumbering(["12"], null), ["chile"]);
  assert.deepEqual(orderNumbering(["12", "36", "1.4", "cuadrante 2"], "chile"), [null, "fdi", "chile", "chile"], "12 no se reinterpreta");
  assert.deepEqual(orderNumbering(["12 y 36"], "chile"), [null]);
  const mixed = apply([{ treatment: "exodoncia simple", where: "12" }, { treatment: "exodoncia simple", where: "36" }], [], { numbering: "chile" });
  assert.deepEqual(mixed.items.map(i => i.teeth), [[36]]); assert.match(mixed.problems[0].reason, /FDI o chilena/);
  assert.deepEqual(apply([{ treatment: "exodoncia simple", where: "12 FDI" }, { treatment: "exodoncia simple", where: "36" }], [], { numbering: "chile" }).items.map(i => i.teeth), [[12], [36]]);
  assert.deepEqual(apply([{ treatment: "exodoncia simple", where: "30" }], [], { numbering: "chile" }).items[0].teeth, [36]);
  assert.deepEqual(apply([{ treatment: "exodoncia simple", where: "36" }], [], { numbering: "chile" }).items[0].teeth, [36]);
});

test("un dato dudoso no bota el resto", () => {
  const r = apply([{ treatment: "exodoncia simple", where: "99" }, { treatment: "exodoncia simple", where: "4.8" }, { treatment: "corona", where: "1.1", price: "350" }]);
  assert.equal(r.items.length, 2);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0].reason, /pieza o zona/);
  assert.match(r.problems[1].reason, /350/);
});

test("repetir no duplica; un valor nuevo corrige la fila; «las coronas a…» completa las que faltan", () => {
  const order = [{ treatment: "corona de zirconio", where: "3.6 y 3.7" }];
  const first = apply(order);
  assert.equal(first.items.length, 2);
  const again = apply(order, first.items);
  assert.deepEqual([again.added, again.updated, again.items.length], [0, 0, 2]);
  const all = apply([{ treatment: "corona de zirconio", price: "300 mil" }], first.items);
  assert.deepEqual(all.items.map(i => i.amount), [300000, 300000]);
  const one = apply([{ treatment: "corona de zirconio", where: "3.7", price: "280 mil" }], all.items);
  assert.deepEqual(one.items.map(i => i.amount), [300000, 280000]);
  assert.equal(apply([{ index: 0, price: "310 mil" }], one.items).items[0].amount, 310000);
});

test("valor total por varias piezas y descuento general", () => {
  const r = apply([{ treatment: "corona", where: "1.1 y 2.1", price: "500 mil", priceIsTotal: true }], [], { discountPercent: 10 });
  assert.equal(r.items.length, 1); assert.deepEqual(r.items[0].teeth, [11, 21]); assert.equal(r.items[0].discountPercent, 10);
});

test("un descuento pedido después se aplica a lo ya anotado", () => {
  const crown = { treatment: "corona de zirconio", where: "3.6", price: "300 mil" };
  const base = apply([crown, { treatment: "exodoncia simple", where: "4.8" }]).items;
  const one = apply([{ treatment: "corona de zirconio", where: "3.6", discountPercent: 10 }], base);
  assert.deepEqual([one.updated, one.items.map(i => i.discountPercent ?? 0)], [1, [10, 0]]);
  assert.equal(apply([{ index: 1, discountPercent: 5 }], base).items[1].discountPercent, 5);
  assert.deepEqual(apply([], base, { discountPercent: 15 }).items.map(i => i.discountPercent), [15, 15]);
  assert.equal(apply([crown], one.items).items[0].discountPercent, 10, "repetir la orden no quita el descuento");
});

test("la unidad de cobro configurada manda: por grupo es una fila", () => {
  const group = [...tariffs, { key: "custom:9", label: "Corona de zirconio", original: "Corona de zirconio", group: "", price: 300000, unit: "grupo", favorite: false }];
  const order = where => applyOneStep([], [{ treatment: "corona de zirconio", where }], { tariffs: group, numbering: "fdi" }).items;
  assert.deepEqual(order("1.1 y 2.1").map(i => [i.teeth, i.amount]), [[[11, 21], 300000]]);
  assert.equal(order("cuadrante 2").length, 1);
});

test("«déjalos por definir» responde la pregunta; negar o preguntar no", () => {
  for (const said of ["Déjalos por definir", "Guárdalo sin precio", "sin valor por ahora"]) assert.equal(acceptsUndefinedValues(said), true, said);
  for (const said of ["No lo dejes sin precio", "¿Cuáles están sin valor?", "Guárdalo"]) assert.equal(acceptsUndefinedValues(said), false, said);
});

test("disponible en los tres motores", () => { for (const e of ["directo", "clinico", "gestion"]) assert.ok(inEngine("make_budget", e)); });

async function clinic(t) {
  const mf = new Miniflare({ modules: true, script: "export default {fetch(){return new Response('x')}}", compatibilityDate: "2026-05-01", d1Databases: { DB: "un-paso-" + crypto.randomUUID() } });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const sql = readFileSync(new URL("../drizzle/0079_budget_drafts.sql", import.meta.url), "utf8").replace(/^--(?!>).*$/gm, "");
  await db.batch(sql.split("--> statement-breakpoint").map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  const budgets = [];
  const ctx = { db, owner: { space: "c", user: "u" }, tariffs: async () => tariffs, hasPayments: async () => false,
    patient: async id => id === 1 ? { id, name: "Ficha ficticia" } : null,
    budgetSource: async (p, id) => { const b = budgets.find(x => x.id === id); return b ? { ...b, version: String(b.v), editable: true } : null; },
    readBudget: async id => budgets.find(b => b.id === id) ?? null,
    persist: async input => {
      if (input.action === "updateBudget") { const b = budgets.find(x => x.id === input.budgetId); Object.assign(b, { title: input.title, items: input.items, v: b.v + 1 }); return { status: 200, body: { budget: { id: b.id, patientId: 1 } } }; }
      const b = { id: 100 + budgets.length, patientId: input.patientId, title: input.title, items: input.items, parentBudgetId: null, v: 1 };
      budgets.push(b); return { status: 201, body: { budget: { id: b.id, patientId: 1 } } };
    } };
  const make = (args) => runDraftOperation("compose", { patientId: 1, numbering: "fdi", ...args }, ctx);
  const drafts = async () => (await runDraftOperation("list", { patientId: 1 }, ctx)).count;
  return { ctx, budgets, make, drafts };
}

test("orden completa con «guárdalo»: una llamada, un folio, y repetirla no crea otro", async t => {
  const { budgets, make, drafts } = await clinic(t);
  const order = { target: "nuevo", save: true, items: [{ treatment: "corona de zirconio", where: "3.6", price: "350 mil" }, { treatment: "exodoncia simple", where: "4.8" }] };
  const r = await make(order);
  assert.equal(r.saved, true, JSON.stringify(r)); assert.equal(r.verified, true); assert.equal(r.totals.total, 390000);
  const again = await make(order);
  assert.equal(again.budgetId, r.budgetId, JSON.stringify(again)); assert.equal(budgets.length, 1); assert.equal(await drafts(), 0);
  // «Agrégale…» tras guardar va al mismo folio.
  const more = await make({ target: "en_curso", save: true, items: [{ treatment: "destartraje" }] });
  assert.equal(more.saved, true, JSON.stringify(more)); assert.equal(more.budgetId, r.budgetId); assert.equal(budgets.length, 1); assert.equal(budgets[0].items.length, 3);
});

test("faltan valores: una sola pregunta, la respuesta completa y guarda", async t => {
  const { budgets, make } = await clinic(t);
  const r = await make({ target: "nuevo", save: true, items: [{ treatment: "corona de zirconio", where: "3.6" }, { treatment: "perno de fibra", where: "3.6" }] });
  assert.equal(r.saved, false); assert.equal(r.needsPriceDecision, true, JSON.stringify(r)); assert.match(r.question, /Corona de zirconio y .*por definir/i); assert.equal(budgets.length, 0);
  const done = await make({ target: "en_curso", save: true, revision: r.revision, items: r.rows.map((row, i) => ({ index: row.index, price: i ? "80 mil" : "350 mil" })) });
  assert.equal(done.verified, true, JSON.stringify(done)); assert.equal(done.totals.total, 430000);
});

test("otro presupuesto nuevo no se mezcla con un borrador anterior; una revisión vieja con index no toca nada", async t => {
  const { make, drafts } = await clinic(t);
  const a = await make({ target: "nuevo", items: [{ treatment: "corona de zirconio", where: "3.6", price: "350 mil" }] });
  const b = await make({ target: "nuevo", items: [{ treatment: "exodoncia simple", where: "4.8" }] });
  assert.notEqual(a.draftId, b.draftId); assert.equal(await drafts(), 2);
  const repeated = await make({ target: "nuevo", items: [{ treatment: "exodoncia simple", where: "4.8" }] });
  assert.equal(repeated.draftId, b.draftId); assert.equal(await drafts(), 2);
  const stale = await make({ target: "en_curso", draftId: b.draftId, revision: "1", items: [{ index: 0, price: "10 mil" }] });
  assert.equal(stale.conflict, true); assert.equal(stale.rows[0].amount, 40000);
  assert.equal((await make({ target: "en_curso", items: [{ treatment: "destartraje" }] })).needsChoice, true, "con dos borradores pregunta cuál");
  assert.equal((await make({ patientId: 9, target: "nuevo" })).reason, "patient_unavailable");
});

test("Niza usa el arancel de la cuenta y rechaza filas ajenas sin crear ni guardar",async t=>{
 const {ctx,budgets,make,drafts}=await clinic(t);
 ctx.requireTariff=true;
 ctx.tariffs=async()=>[{key:"custom:81",label:"Profilaxis propia",original:"Profilaxis propia",price:34000,unit:"sesión",group:"General",favorite:false}];
 const bad=await make({target:"nuevo",save:true,items:[{treatment:"Otro servicio",price:"80 mil"}]});
 assert.equal(bad.saved,false);assert.equal(bad.needsClarification,true);assert.equal(await drafts(),0);
 const ready=await make({target:"nuevo",items:[{treatment:"Profilaxis propia"}]});
 assert.equal(ready.rows[0].amount,34000);
 const ref={draftId:ready.draftId,patientId:1,revision:ready.revision,channel:"niza"};
 const fake=await runDraftOperation("edit",{...ref,operation:"add",row:{tariffKey:"custom:82"},tariff:{key:"custom:82",price:90000}},ctx);
 assert.equal(fake.changed,false);
 const mixed=await make({...ref,save:true,items:[{treatment:"Profilaxis propia"},{treatment:"Otra"}]});
 assert.equal(mixed.changed,false);assert.equal(budgets.length,0);
 const saved=await runDraftOperation("save",ref,ctx);
 assert.equal(saved.verified,true);assert.equal(budgets[0].items.length,1);assert.equal(budgets[0].items[0].customTariffId,81);
 assert.equal(budgets[0].items[0].amount,34000);
});

test("según arancel conserva la prestación canónica y el borrador sin repetir la pregunta anterior",async t=>{
 const {ctx,budgets,make,drafts}=await clinic(t);
 ctx.requireTariff=true;
 const a={key:"custom:71",label:"Obturación de dos caras",original:"Obturación de dos caras",unit:"pieza",price:null,group:"General",favorite:false};
 const b={...a,key:"custom:72",label:"Obturación cervical",original:"Obturación cervical",price:37000};
 ctx.tariffs=async()=>[a,b];
 const initial=await make({target:"nuevo",items:[{treatment:a.label+", según arancel",where:"1.6"}]});
 assert.match(initial.question,/valor/i);
 assert.equal(initial.rows[0].treatment,a.label);
 const ref={draftId:initial.draftId,target:"en_curso"};
 for(const where of ["1.5","1.4"]){
   const next=await make({...ref,items:[{treatment:b.label+" según el arancel",where}]});
   assert.equal(next.draftId,initial.draftId);
   assert.equal(next.question,undefined);
   assert.equal(next.rows.at(-1).amount,37000);
   assert.equal(next.rows[0].amount,null);
 }
 const again=await make({...ref,items:[{treatment:a.label,where:"1.6"}]});
 assert.equal(again.rows.length,3);assert.equal(again.question,undefined);
 const save=await make({...ref,save:true,items:[{treatment:b.label,where:"1.4"}]});
 assert.equal(save.needsPriceDecision,true);assert.match(save.question,/valor/i);
 assert.equal(await drafts(),1);assert.equal(budgets.length,0);
 ctx.tariffs=async()=>[a,{...a,key:"custom:73"}];
 for(const treatment of [a.label+" según arancel",a.label+" de otro material según arancel"]){
   const bad=await make({...ref,items:[{treatment,where:"1.8"}]});
   assert.equal(bad.needsClarification,true);
 }
});
