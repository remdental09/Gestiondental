import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CASH_DDL, addCashMovement, cashDetail, closeCash, closedCashSessions, differenceOf, openCash, openCashSession, openOvernight, paymentsOutsideCash, summarizeCash, voidCashMovement } from "../lib/cash.ts";
import { apiDenied, navAllowed } from "../lib/role-policy.ts";
import { buildAppUrl, parseAppUrl } from "../lib/app-url.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sqlite = await import("node:sqlite").catch(() => null);
const skip = !sqlite && "node:sqlite no disponible";
const OWNER = "clinica-prueba", ana = { id: "persona-1", name: "Persona de Prueba" };
const at = (day, time) => `2026-03-${day}T${time}:00.000Z`;

function database() {
  const db = new sqlite.DatabaseSync(":memory:");
  db.exec("CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT)");
  db.exec("CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT, patient_id INTEGER, amount INTEGER, method TEXT, concept TEXT DEFAULT '', paid_on TEXT, request_id TEXT, created_at TEXT)");
  db.prepare("INSERT INTO patients VALUES (1, ?, 'Paciente de Ejemplo')").run(OWNER);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
  });
  const pay = (amount, method, createdAt, { paidOn = createdAt.slice(0, 10), requestId = null, owner = OWNER } = {}) =>
    db.prepare("INSERT INTO payments (owner_id, patient_id, amount, method, paid_on, request_id, created_at) VALUES (?, 1, ?, ?, ?, ?, ?)").run(owner, amount, method, paidOn, requestId, createdAt);
  return { db: { prepare: (sql) => statement(sql) }, pay, raw: db };
}
const open = async (db, amount = 20000, now = at("10", "12:00")) => {
  const result = await openCash(db, OWNER, ana, { amount }, now);
  assert.equal(result.ok, true);
  return result.value;
};

test("solo el efectivo está en la gaveta; los movimientos anulados no suman", () => {
  const summary = summarizeCash(10000,
    [{ amount: 30000, method: "efectivo" }, { amount: 50000, method: "debito" }, { amount: 15000, method: "transferencia" }],
    [{ kind: "gasto", amount: 4000, voidedAt: null }, { kind: "ingreso", amount: 2000, voidedAt: null }, { kind: "gasto", amount: 9000, voidedAt: "x" }]);
  assert.equal(summary.expectedCash, 38000);
  assert.equal(summary.collected, 95000);
  assert.deepEqual(summary.byMethod.debito, { count: 1, total: 50000 });
  assert.deepEqual(differenceOf(37000, 38000), { amount: -1000, tone: "falta" });
  assert.equal(differenceOf(38000, 38000).tone, "ok");
  assert.equal(differenceOf(39000, 38000).tone, "sobra");
});

test("se abre una sola caja y los cobros entran solos", { skip }, async () => {
  const { db, pay } = database();
  assert.equal((await openCash(db, OWNER, ana, { amount: "" })).ok, false);
  pay(7000, "efectivo", at("10", "11:00"));
  const session = await open(db);
  const again = await openCash(db, OWNER, ana, { amount: 0 }, at("10", "12:05"));
  assert.equal(again.ok, false);
  assert.equal(again.status, 409);
  pay(30000, "efectivo", at("10", "13:00"));
  pay(45000, "credito", at("10", "13:30"));
  // Historia traída de otra plataforma y un cobro de otra clínica: nunca entran.
  pay(99000, "efectivo", at("10", "14:00"), { requestId: "imp:pay:abc" });
  pay(88000, "efectivo", at("10", "14:00"), { owner: "otra-clinica" });
  // Anotado hoy pero recibido antes de abrir: se muestra aparte y no suma.
  pay(5000, "efectivo", at("10", "15:00"), { paidOn: "2026-03-08" });
  const detail = await cashDetail(db, OWNER, session.id);
  assert.equal(detail.summary.expectedCash, 50000);
  assert.equal(detail.summary.collected, 75000);
  assert.equal(detail.payments.length, 2);
  assert.equal(detail.payments[0].patientName, "Paciente de Ejemplo");
  assert.deepEqual(detail.backdated.map((p) => p.amount), [5000]);
  assert.deepEqual((await paymentsOutsideCash(db, OWNER, "2026-03-10")).map((p) => p.amount), [7000]);
  assert.equal(await cashDetail(db, "otra-clinica", session.id), null);
});

test("gastos e ingresos: con motivo, sin repetirse, sin dejar la caja en negativo y anulables", { skip }, async () => {
  const { db } = database();
  const session = await open(db, 10000);
  const add = (input, now = at("10", "13:00")) => addCashMovement(db, OWNER, ana, { sessionId: session.id, ...input }, now);
  assert.equal((await add({ kind: "gasto", amount: 3000, reason: "" })).ok, false);
  assert.equal((await add({ kind: "gasto", amount: 0, reason: "Insumos" })).ok, false);
  assert.equal((await add({ kind: "gasto", amount: 12000, reason: "Insumos" })).status, 409);
  const income = await add({ kind: "ingreso", amount: 5000, reason: "Sencillo para vueltos" });
  const spent = await add({ kind: "gasto", amount: 12000, reason: "Insumos", requestId: "r1" });
  const repeated = await add({ kind: "gasto", amount: 12000, reason: "Insumos", requestId: "r1" });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.value.movements.length, 2);
  assert.equal(spent.value.summary.expectedCash, 3000);
  const incomeId = income.value.movements[0].id, expenseId = spent.value.movements.find((m) => m.kind === "gasto").id;
  assert.equal((await voidCashMovement(db, OWNER, ana, incomeId)).status, 409);
  assert.equal((await voidCashMovement(db, "otra-clinica", ana, expenseId)).status, 404);
  const voided = await voidCashMovement(db, OWNER, ana, expenseId, at("10", "14:00"));
  assert.equal(voided.value.summary.expectedCash, 15000);
  assert.equal(voided.value.movements.length, 2, "lo anulado queda a la vista");
});

test("cierre con arqueo: avisa si entró un cobro mientras se contaba y deja la caja intocable", { skip }, async () => {
  const { db, pay } = database();
  const session = await open(db, 20000);
  pay(30000, "efectivo", at("10", "13:00"));
  const close = (input, now = at("10", "22:00")) => closeCash(db, OWNER, ana, { sessionId: session.id, counted: 49000, leftFund: 20000, expected: 50000, ...input }, now);
  assert.equal((await close({ counted: undefined })).ok, false);
  assert.equal((await close({ leftFund: 60000 })).ok, false);
  assert.equal((await close({ expected: 20000 })).status, 409);
  const done = await close({ note: "Falta vuelto" });
  assert.equal(done.ok, true);
  const closed = done.value.session;
  assert.deepEqual([closed.expectedCash, closed.countedCash, closed.leftFund, closed.closedByName], [50000, 49000, 20000, ana.name]);
  assert.equal(await openCashSession(db, OWNER), null);
  assert.equal((await close({})).status, 409);
  assert.equal((await addCashMovement(db, OWNER, ana, { sessionId: session.id, kind: "gasto", amount: 1000, reason: "Tarde" })).status, 409);
  pay(8000, "efectivo", at("10", "23:00"));
  assert.equal((await cashDetail(db, OWNER, session.id)).summary.cashPayments, 30000);
  const next = await open(db, 20000, at("11", "12:00"));
  assert.equal(next.previousFund, 20000);
  assert.equal((await closedCashSessions(db, OWNER)).length, 1);
});

test("el propio cierre rechaza un cobro que entra entre la lectura y la escritura", { skip }, async () => {
  const { db, pay } = database();
  const session = await open(db, 0);
  const racing = { prepare: (sql) => { if (sql.startsWith("UPDATE cash_sessions")) pay(1000, "efectivo", at("10", "13:00")); return db.prepare(sql); } };
  const result = await closeCash(racing, OWNER, ana, { sessionId: session.id, counted: 0, leftFund: 0, expected: 0 }, at("10", "22:00"));
  assert.equal(result.status, 409);
  assert.notEqual(await openCashSession(db, OWNER), null);
});

test("una caja abierta de un día para otro se avisa según el día de Chile", () => {
  // 02:00 UTC del día 11 todavía es la noche del 10 en Chile.
  assert.equal(openOvernight({ openedAt: "2026-03-11T02:00:00.000Z", closedAt: null }, "2026-03-10"), false);
  assert.equal(openOvernight({ openedAt: "2026-03-11T02:00:00.000Z", closedAt: null }, "2026-03-11"), true);
  assert.equal(openOvernight({ openedAt: "2026-03-09T12:00:00.000Z", closedAt: "2026-03-09T22:00:00.000Z" }, "2026-03-11"), false);
});

test("recepción usa la caja y la asistente no; la sección tiene su dirección", () => {
  for (const method of ["GET", "POST"]) {
    assert.equal(apiDenied("recepcion", method, "/api/caja"), null);
    assert.ok(apiDenied("asistente", method, "/api/caja"));
  }
  assert.equal(navAllowed("recepcion", "Caja"), true);
  assert.equal(navAllowed("asistente", "Caja"), false);
  const url = buildAppUrl({ section: "Caja", patientId: 0, tab: "evoluciones" });
  assert.equal(url, "/?seccion=caja");
  assert.equal(parseAppUrl("?seccion=caja").section, "Caja");
  assert.match(source("app/api/caja/route.ts"), /spaceRoleOf\(user\) === "asistente"/);
});

test("la migración 0037 crea lo mismo que usa la aplicación", { skip }, () => {
  const migrated = new sqlite.DatabaseSync(":memory:"), runtime = new sqlite.DatabaseSync(":memory:");
  migrated.exec(source("drizzle/0037_cash_register.sql"));
  for (const sql of CASH_DDL) runtime.exec(sql);
  const shape = (db) => db.prepare("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name LIKE 'cash%' ORDER BY name").all().map((row) => ({ ...row }));
  assert.deepEqual(shape(migrated), shape(runtime));
  assert.match(source("drizzle/meta/_journal.json"), /0037_cash_register/);
});
