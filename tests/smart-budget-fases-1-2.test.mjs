import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { budgetLineAmount, parseBudgetDecimal } from "../lib/budget-pricing.ts";
import { budgetItemsProblem, budgetTotals, normalizeBudgetItems, encodeBudgetData, decodeBudgetData, withBudgetItemIds, preservesPaidBudgetRows } from "../lib/budget-plans.ts";
import { cartola } from "../lib/payment-allocation.ts";

test("decimales chilenos, cálculo exacto y pesos enteros", () => {
  assert.equal(parseBudgetDecimal("1.490.000,50", 2, true), 1490000.5);
  assert.equal(parseBudgetDecimal("1,25", 3), 1.25);
  assert.equal(parseBudgetDecimal("2,5,4", 3), null);
  assert.equal(budgetLineAmount(1.5, 100.33), 150);
  assert.equal(budgetLineAmount(0.5, 101), 51);
  assert.equal(budgetLineAmount(0, 100), null);
  assert.equal(budgetLineAmount(1, null), null);
});
test("normalización conserva cantidad y arancel, valida total y mantiene cartola", () => {
  const row = { label: "Servicio ficticio", amount: 1500, quantity: 1.5, unitPrice: 1000, billingUnit: "sesión", discountPercent: 6.72, itemId: "test-1" };
  const normalized = normalizeBudgetItems([row]);
  assert.deepEqual(normalized, [row]);
  assert.deepEqual(budgetTotals(normalized), {subtotal:1500, discount:101, total:1399});
  assert.equal(cartola(normalized, []).total, 1399);
  assert.equal(budgetItemsProblem([{...row, amount: 1501}]).field, "amount");
  assert.equal(budgetItemsProblem([{...row, unitPrice: null}]).field, "amount");
  assert.equal(budgetItemsProblem([row, row]).field, "items");
  assert.deepEqual(decodeBudgetData(encodeBudgetData(normalized, {isAlternative:false,parentBudgetId:null})).items, normalized);
});
test("registros históricos no cambian y planes mayores a 30 son válidos", () => {
  const old = [{label:"Evaluación",amount:10000}];
  assert.deepEqual(decodeBudgetData(JSON.stringify(old)).items, old);
  const ids = withBudgetItemIds(old);
  assert.ok(ids[0].itemId);
  assert.equal(withBudgetItemIds(ids)[0].itemId, ids[0].itemId);
  assert.equal(budgetItemsProblem(Array.from({length:32}, (_,i)=>({label:"Prueba "+i,amount:100}))), null);
});
test("no se desasocia un abono al editar un plan con pagos", () => {
  const old = [{label:"Corona",amount:100,teeth:[36],itemId:"a"},{label:"Corona",amount:100,teeth:[37],itemId:"b"}];
  assert.equal(preservesPaidBudgetRows(old, [old[1],old[0]]), false);
  assert.equal(preservesPaidBudgetRows(old, [old[0]]), false);
  assert.equal(preservesPaidBudgetRows(old, [{...old[0],amount:120},old[1],{label:"Control",amount:10}]), true);
});

test("editor compacto mantiene índices reales y selección anatómica", () => {
  const editor = readFileSync(new URL("../components/budget-plan.tsx", import.meta.url), "utf8");
  const picker = readFileSync(new URL("../components/zone-picker.tsx", import.meta.url), "utf8");
  assert.match(editor, /aria-label="Filtrar prestaciones por zona"/);
  assert.match(editor, /items\.map\(\(item, index\)/);
  assert.match(editor, /Precio unitario CLP/);
  assert.match(picker, /aria-label="Selector visual de piezas"/);
});

test("descuento fijo excluyente y cartola con pesos enteros", () => {
  const row = {label:"Prueba", amount:1500, quantity:1.5, unitPrice:1000, discountAmount:250};
  const normalized = normalizeBudgetItems([row]);
  assert.deepEqual(normalized, [row]);
  assert.deepEqual(budgetTotals(normalized), {subtotal:1500, discount:250, total:1250});
  assert.equal(cartola(normalized, []).total, 1250);
  for (const discountAmount of [-1, 1501, 1.5, null]) assert.equal(budgetItemsProblem([{...row,discountAmount}]).field,"discount");
  assert.equal(budgetItemsProblem([{...row,discountPercent:10}]).field,"discount");
});
