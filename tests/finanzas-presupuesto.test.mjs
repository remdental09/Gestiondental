import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { countsForPatientFinance, financeSummary, patientFinance } from "../lib/budget-finance.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const item = (label, amount, extra = {}) => ({ label, amount, ...extra });
// 100.000 terminada · 50.000 iniciada · 50.000 pendiente con 10 % (= 45.000) → presupuestado 195.000.
const plan = () => [item("Endodoncia", 100000, { doneOn: "2026-11-10" }), item("Perno", 50000, { status: "iniciada", startedOn: "2026-11-12" }), item("Corona", 50000, { discountPercent: 10 })];

test("las tres columnas: presupuestado, ejecutado (solo terminadas) y pagado", () => {
  const s = financeSummary(plan(), 60000);
  assert.equal(s.budgeted, 195000);
  assert.equal(s.executed, 100000);
  assert.equal(s.paid, 60000);
});

test("lo ejecutado sin pagar es «por cobrar»; falta ejecutar y falta pagar salen del presupuestado", () => {
  const s = financeSummary(plan(), 60000);
  assert.equal(s.toCollect, 40000);
  assert.equal(s.advance, 0);
  assert.equal(s.toExecute, 95000);
  assert.equal(s.toPay, 135000);
});

test("pagar más de lo ejecutado es abono adelantado y no deja nada por cobrar", () => {
  const s = financeSummary(plan(), 150000);
  assert.equal(s.toCollect, 0);
  assert.equal(s.advance, 50000);
  assert.equal(s.toPay, 45000);
});

test("pagar de más sobre el presupuestado no deja «falta pagar» negativo", () => {
  const s = financeSummary(plan(), 250000);
  assert.equal(s.toPay, 0);
  assert.equal(s.advance, 150000);
});

test("las prestaciones «por definir» avisan que los totales están incompletos", () => {
  assert.equal(financeSummary([item("Prótesis", 0)], 0).hasUndefinedValue, true);
  assert.equal(financeSummary(plan(), 0).hasUndefinedValue, false);
});

test("al día: ejecutado igual a pagado no deja deuda ni anticipo", () => {
  const s = financeSummary(plan(), 100000);
  assert.equal(s.toCollect, 0);
  assert.equal(s.advance, 0);
});

test("total del paciente: suma planes principales y no compensa la deuda de uno con el anticipo de otro", () => {
  const plans = [
    { id: 1, isAlternative: false, status: "Aceptado", items: plan() },
    { id: 2, isAlternative: false, status: "Aceptado", items: [item("Limpieza", 30000, { doneOn: "2026-11-20" })] },
  ];
  const t = patientFinance(plans, { 1: 60000, 2: 50000 });
  assert.equal(t.planCount, 2);
  assert.equal(t.budgeted, 225000);
  assert.equal(t.executed, 130000);
  assert.equal(t.paid, 110000);
  assert.equal(t.toCollect, 40000, "el plan 1 debe 40.000");
  assert.equal(t.advance, 20000, "el plan 2 tiene 20.000 adelantados");
});

test("las alternativas y los planes anulados o rechazados no cuentan en el total del paciente", () => {
  assert.equal(countsForPatientFinance({ isAlternative: true, status: "Borrador" }), false);
  assert.equal(countsForPatientFinance({ isAlternative: false, status: "Anulado" }), false);
  assert.equal(countsForPatientFinance({ isAlternative: false, status: "Rechazado" }), false);
  assert.equal(countsForPatientFinance({ isAlternative: false, status: "Aceptado" }), true);
  const t = patientFinance([
    { id: 1, isAlternative: false, status: "Aceptado", items: [item("A", 10000)] },
    { id: 2, isAlternative: true, status: "Borrador", items: [item("B", 99000)] },
    { id: 3, isAlternative: false, status: "Anulado", items: [item("C", 77000)] },
  ], {});
  assert.equal(t.planCount, 1);
  assert.equal(t.budgeted, 10000);
});

test("la tarjeta del plan usa el bloque de tres columnas y ya no tiene los dos bloques con definiciones distintas", () => {
  const card = source("components/budget-plan.tsx");
  assert.match(card, /<FinanceTriad summary=\{financeSummary\(budget\.items, paid\)\}/);
  assert.doesNotMatch(card, /Saldo pendiente/);
  assert.doesNotMatch(card, /Realizado sin pagar/);
  assert.match(source("components/finance-triad.tsx"), /Presupuestado[\s\S]*Ejecutado[\s\S]*Pagado/);
});

test("el total del paciente va arriba de los planes y solo con dos o más planes", () => {
  const page = source("app/page.tsx");
  assert.match(page, /<PatientFinanceSummary budgets=\{patientBudgets\} payments=\{patientPayments\}\/>\s*<Suspense fallback=\{null\}><BudgetCardsBoard/);
  assert.match(source("components/patient-finance-summary.tsx"), /planCount < 2\) return null/);
});

test("el dictado no escribe dinero: el control financiero es solo de lectura", () => {
  const logic = source("lib/budget-finance.ts");
  assert.doesNotMatch(logic, /fetch\(|INSERT|UPDATE|DELETE/i);
});
