import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { adjustPrice, parsePercent, percentLabel, planAdjustment, pricedTariffs, sameTariffs, ROUNDINGS, validPercent } from "../lib/tariff-adjust.ts";
import { applyAdjustment, lastAdjustment, undoAdjustment } from "../app/tariff-adjust-db.ts";
import { MAX_PRICE } from "../lib/aranceles.ts";

test("porcentaje escrito con coma, punto o signo %, hasta dos decimales", () => {
  assert.equal(parsePercent("4,5"), 450);
  assert.equal(parsePercent(" 4.05 % "), 405);
  assert.equal(parsePercent("12"), 1200);
  for (const bad of ["", "0", "abc", "-3", "4,555", "1.000"]) assert.equal(parsePercent(bad), null, bad);
  assert.equal(validPercent(10_001), false);
  assert.equal(validPercent(-9_001), false);
  assert.equal(validPercent(0), false);
  assert.equal(percentLabel(450), "+4,5 %");
});

test("reajuste con redondeo elegido", () => {
  assert.equal(adjustPrice(45_000, 450, 1), 47_025);
  assert.equal(adjustPrice(45_000, 450, 100), 47_000);
  assert.equal(adjustPrice(45_000, 450, 1000), 47_000);
  assert.equal(adjustPrice(45_000, -1000, 100), 40_500);
});

test("el redondeo no invierte el sentido ni deja precios en cero", () => {
  for (const price of [1, 40, 1_040, 9_990, 39_794]) for (const rounding of ROUNDINGS) {
    assert.ok(adjustPrice(price, 30, rounding) >= price, `sube ${price}/${rounding}`);
    const down = adjustPrice(price, -30, rounding);
    assert.ok(down <= price && down >= 1, `baja ${price}/${rounding}`);
  }
});

test("solo entran las prestaciones con precio, y se avisa si alguna supera el máximo", () => {
  const { rows, count, seen } = pricedTariffs({ "5001001": 20_000 }, [{ id: 1, price: 30_000 }, { id: 2, price: null }]);
  assert.equal(count, 2);
  assert.deepEqual(seen, { "catalog:5001001": 20_000, "custom:1": 30_000 });
  assert.equal(sameTariffs({ "custom:1": 30_000, "catalog:5001001": 20_000 }, seen), true);
  assert.equal(sameTariffs({ "catalog:5001001": 25_000, "custom:1": 25_000 }, seen), false);
  assert.equal(sameTariffs(null, seen), false);
  assert.deepEqual(planAdjustment(rows, 1000, 100).changes, [["catalog:5001001", 20_000, 22_000], ["custom:1", 30_000, 33_000]]);
  assert.equal(planAdjustment([["custom:1", MAX_PRICE]], 100, 1).tooHigh, true);
});

// Adaptador D1 mínimo sobre SQLite en memoria (datos ficticios); batch es una transacción, como en D1.
function d1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("../drizzle/0081_tariff_adjustments.sql", import.meta.url), "utf8"));
  sql.exec("CREATE TABLE prestacion_prices (owner_id TEXT NOT NULL, code TEXT NOT NULL, price INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, code)); CREATE TABLE custom_prestaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, specialty TEXT NOT NULL, name TEXT NOT NULL, price INTEGER, created_at TEXT NOT NULL)");
  sql.exec("INSERT INTO prestacion_prices VALUES ('ana','5001001',20000,''),('ana','5001002',35000,''),('beto','5001001',99000,''); INSERT INTO custom_prestaciones (owner_id,specialty,name,price,created_at) VALUES ('ana','general','Uno',50000,''),('ana','general','Dos',NULL,''),('beto','general','Tres',70000,'')");
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...args).changes) } }),
    first: async () => sql.prepare(q).get(...args) ?? null,
  });
  const db = { prepare: q => stmt(q), batch: async list => { sql.exec("BEGIN"); try { const out = []; for (const s of list) out.push(await s.run()); sql.exec("COMMIT"); return out; } catch (error) { sql.exec("ROLLBACK"); throw error; } } };
  const prices = owner => [...sql.prepare("SELECT price FROM prestacion_prices WHERE owner_id = ? ORDER BY code").all(owner), ...sql.prepare("SELECT price FROM custom_prestaciones WHERE owner_id = ? ORDER BY id").all(owner)].map(row => row.price);
  return { sql, db, prices };
}
const input = { percent: 1000, rounding: 100, seen: { "catalog:5001001": 20_000, "catalog:5001002": 35_000, "custom:1": 50_000 }, changes: [["catalog:5001001", 20_000, 22_000], ["catalog:5001002", 35_000, 38_500], ["custom:1", 50_000, 55_000]] };

test("reajusta todo el arancel propio, sin tocar el de otro profesional, y un doble toque no lo aplica dos veces", async () => {
  const { sql, db, prices } = d1();
  assert.equal(await applyAdjustment(db, "ana", input), true);
  assert.deepEqual(prices("ana"), [22_000, 38_500, 55_000, null]);
  assert.deepEqual(prices("beto"), [99_000, 70_000]);
  assert.equal(await applyAdjustment(db, "ana", input), false);
  assert.deepEqual(prices("ana"), [22_000, 38_500, 55_000, null]);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM tariff_adjustments").get().n, 1);
});

test("si otra pestaña cambió precios sin alterar la suma, no aplica ni registra nada", async () => {
  const { sql, db, prices } = d1();
  sql.exec("UPDATE prestacion_prices SET price = CASE code WHEN '5001001' THEN 25000 ELSE 30000 END WHERE owner_id = 'ana'");
  assert.equal(await applyAdjustment(db, "ana", input), false);
  assert.deepEqual(prices("ana"), [25_000, 30_000, 50_000, null]);
  assert.equal(await lastAdjustment(db, "ana"), null);
});

test("deshacer devuelve los precios y conserva lo editado a mano después; otro profesional no puede deshacerlo", async () => {
  const { sql, db, prices } = d1();
  await applyAdjustment(db, "ana", input);
  const last = await lastAdjustment(db, "ana");
  assert.deepEqual([last.percent, last.changed], [1000, 3]);
  assert.equal(await undoAdjustment(db, "beto", last.id), null);
  sql.exec("UPDATE prestacion_prices SET price = 40000 WHERE owner_id = 'ana' AND code = '5001002'");
  assert.equal(await undoAdjustment(db, "ana", last.id), 2);
  assert.deepEqual(prices("ana"), [20_000, 40_000, 50_000, null]);
  assert.equal(await undoAdjustment(db, "ana", last.id), null);
  assert.equal(await lastAdjustment(db, "ana"), null);
});

test("el catálogo completo más 500 propias se reajusta en una sola pasada rápida", async () => {
  const { sql, db } = d1();
  sql.exec("DELETE FROM prestacion_prices; DELETE FROM custom_prestaciones");
  const changes = [];
  for (let i = 0; i < 830; i++) { const code = String(5_100_000 + i); sql.prepare("INSERT INTO prestacion_prices VALUES ('ana',?,10000,'')").run(code); changes.push([`catalog:${code}`, 10_000, 11_000]); }
  for (let i = 0; i < 500; i++) { const id = sql.prepare("INSERT INTO custom_prestaciones (owner_id,specialty,name,price,created_at) VALUES ('ana','general','X',10000,'')").run().lastInsertRowid; changes.push([`custom:${id}`, 10_000, 11_000]); }
  const start = performance.now();
  assert.equal(await applyAdjustment(db, "ana", { percent: 1000, rounding: 1, changes, seen: Object.fromEntries(changes.map(([key, before]) => [key, before])) }), true);
  assert.ok(performance.now() - start < 2_000);
  assert.equal(sql.prepare("SELECT (SELECT SUM(price) FROM prestacion_prices) + (SELECT SUM(price) FROM custom_prestaciones) AS s").get().s, 14_630_000);
});

test("deshacer comprueba el último reajuste dentro del lote aunque haya intervenido otra pestaña", async () => {
  const { db, prices } = d1();
  await applyAdjustment(db, "ana", input);
  const first = await lastAdjustment(db, "ana");
  const other = {
    ...input,
    seen: { "catalog:5001001": 22_000, "catalog:5001002": 38_500, "custom:1": 55_000 },
    changes: [["catalog:5001001", 22_000, 24_200]],
  };
  const concurrent = { ...db, async batch(statements) {
    assert.equal(await applyAdjustment(db, "ana", other), true);
    return db.batch(statements);
  }};
  assert.equal(await undoAdjustment(concurrent, "ana", first.id), null);
  assert.deepEqual(prices("ana"), [24_200, 38_500, 55_000, null]);
  assert.equal(await undoAdjustment(db, "ana", (await lastAdjustment(db, "ana")).id), 1);
  assert.equal(await undoAdjustment(db, "ana", first.id), 3);
  assert.deepEqual(prices("ana"), [20_000, 35_000, 50_000, null]);
});
