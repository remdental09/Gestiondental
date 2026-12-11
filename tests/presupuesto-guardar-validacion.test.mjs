import test from "node:test";
import assert from "node:assert/strict";
import { budgetItemsProblem, budgetTotals, normalizeBudgetItems, withoutBlankBudgetRows } from "../lib/budget-plans.ts";

// Datos ficticios. Caso reportado: subtotal $1.490.000, descuentos −$100.128 (6,72 %), «Guardar» fallaba con un aviso genérico.
const plan = [
  { label: "Implante oseointegrado", amount: 790000, phase: "Fase 1", discountPercent: 6.72 },
  { label: "Corona sobre implante", amount: 450000, phase: "Fase 2", discountPercent: 6.72 },
  { label: "Destartraje", amount: 250000, phase: "Fase 1", discountPercent: 6.72 },
];

test("un descuento con decimales (6,72 %) ya no impide guardar", () => {
  assert.equal(budgetItemsProblem(plan), null);
  const items = normalizeBudgetItems(plan);
  assert.ok(items);
  assert.equal(items[0].discountPercent, 6.72);
  assert.deepEqual(budgetTotals(items), { subtotal: 1490000, discount: 100128, total: 1389872 });
});

test("el descuento se guarda con dos decimales como máximo", () => {
  const items = normalizeBudgetItems([{ label: "Resina", amount: 40000, discountPercent: 12.3456 }]);
  assert.equal(items[0].discountPercent, 12.35);
});

test("el aviso dice qué prestación y qué campo falla", () => {
  assert.deepEqual(budgetItemsProblem([...plan, { label: "Exodoncia", amount: 0 }]),
    { index: 3, field: "amount", message: "Prestación 4 «Exodoncia»: falta el valor en pesos." });
  assert.deepEqual(budgetItemsProblem([plan[0], { label: "  ", amount: 30000 }]),
    { index: 1, field: "label", message: "Prestación 2: falta el nombre de la prestación." });
  assert.equal(budgetItemsProblem([{ label: "Resina", amount: 40000.5 }]).message, "Prestación 1 «Resina»: el valor debe ser en pesos enteros, sin decimales.");
  assert.equal(budgetItemsProblem([{ label: "Resina", amount: 40000, discountPercent: 120 }]).field, "discount");
  assert.equal(budgetItemsProblem([]).field, "items");
});

test("valor 0 se acepta solo donde el plan admite valores por definir", () => {
  const rows = [{ label: "Evaluación", amount: 0 }];
  assert.equal(budgetItemsProblem(rows, false).field, "amount");
  assert.equal(budgetItemsProblem(rows, true), null);
});

test("la fila vacía que queda al final no bloquea el guardado", () => {
  const rows = [...plan, { label: "", amount: 0, phase: "Fase 1", discountPercent: 0 }];
  assert.equal(budgetItemsProblem(rows).index, 3);
  const kept = withoutBlankBudgetRows(rows);
  assert.equal(kept.length, 3);
  assert.equal(budgetItemsProblem(kept), null);
  // Si todo está en blanco no se descarta nada: el aviso pide completar la primera.
  assert.equal(withoutBlankBudgetRows([{ label: "", amount: 0 }]).length, 1);
});
