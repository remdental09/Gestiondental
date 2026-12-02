import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { countsForPatientFinance, financeSummary, isClosedPlan, patientFinance } from "../lib/budget-finance.ts";
import { budgetProgress, budgetTotals } from "../lib/budget-plans.ts";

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
  assert.match(card, /<FinanceTriad summary=\{financeSummary\(budget\.items, paid, /);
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

test("descuentos con redondeo: el presupuestado coincide con el total del plan", () => {
  const items = [1, 2, 3].map(n => item("Prestación " + n, 33335, { discountPercent: 15 }));
  assert.equal(financeSummary(items, 0).budgeted, 85005);
  assert.equal(financeSummary(items, 0).budgeted, budgetTotals(items).total);
});

test("un plan sin prestaciones queda en cero y un pago suelto es abono adelantado", () => {
  const s = financeSummary([], 5000);
  assert.deepEqual([s.budgeted, s.executed, s.toCollect, s.toExecute, s.toPay, s.advance], [0, 0, 0, 0, 0, 5000]);
});

test("una prestación en «desevolución» no cuenta como ejecutada", () => {
  const s = financeSummary([item("Corona", 80000, { status: "desevolucion" })], 0);
  assert.equal(s.executed, 0);
  assert.equal(s.toExecute, 80000);
});

test("una prestación «por definir» ya terminada también avisa que los totales están incompletos", () => {
  assert.equal(financeSummary([item("Prótesis", 0, { doneOn: "2026-11-10" })], 0).hasUndefinedValue, true);
});

test("«Por cobrar» es exactamente lo que ya usan las alertas, el panel y la agenda (owedForDone)", () => {
  for (const paid of [0, 1, 60000, 100000, 150000, 400000]) {
    assert.equal(financeSummary(plan(), paid).toCollect, budgetProgress(plan(), paid).owedForDone, "pagado " + paid);
    assert.equal(financeSummary(plan(), paid).advance, budgetProgress(plan(), paid).advance, "pagado " + paid);
  }
});

test("un plan con «Alta» está cerrado: lo no ejecutado se descartó y no infla «falta ejecutar» ni «falta pagar»", () => {
  assert.equal(isClosedPlan("Alta"), true);
  assert.equal(isClosedPlan(" alta "), true);
  assert.equal(isClosedPlan("Borrador"), false);
  const abierto = financeSummary(plan(), 60000);
  const cerrado = financeSummary(plan(), 60000, { closed: true });
  assert.equal(cerrado.budgeted, abierto.budgeted);
  assert.equal(cerrado.executed, abierto.executed);
  assert.equal(cerrado.toCollect, 40000, "lo hecho y no pagado se sigue cobrando");
  assert.equal(cerrado.toExecute, 0);
  assert.equal(cerrado.toPay, 0);
});

test("el total del paciente aplica el cierre por «Alta» a cada plan", () => {
  const t = patientFinance([
    { id: 1, isAlternative: false, status: "Alta", items: plan() },
    { id: 2, isAlternative: false, status: "Borrador", items: [item("Limpieza", 30000)] },
  ], { 1: 60000, 2: 0 });
  assert.equal(t.toCollect, 40000);
  assert.equal(t.toExecute, 30000, "solo lo que falta del plan abierto");
  assert.equal(t.toPay, 30000, "solo lo que falta pagar del plan abierto");
});

test("la tarjeta del plan cierra el cálculo con «Alta» y el total del paciente avisa de los abonos sin plan", () => {
  assert.match(source("components/budget-plan.tsx"), /\{ closed: isClosedPlan\(budget\.status\) \}/);
  const summary = source("components/patient-finance-summary.tsx");
  assert.match(summary, /payment\.budgetId === null\) unlinkedPaid \+= payment\.amount/);
  assert.match(summary, /unlinkedPaid=\{unlinkedPaid\}/);
  assert.match(source("components/finance-triad.tsx"), /abonos sin plan asociado/);
});

test("los montos no se desbordan en pantallas angostas y las barras no necesitan leyenda", () => {
  const triad = source("components/finance-triad.tsx");
  assert.match(triad, /min-w-0/);
  assert.match(triad, /break-words/);
  assert.doesNotMatch(triad, /Barra de arriba/);
});

test("el aviso al registrar un pago y la alerta usan los mismos nombres que la tarjeta", () => {
  assert.match(source("app/page.tsx"), /Falta pagar: \$/);
  assert.doesNotMatch(source("app/page.tsx"), /Saldo pendiente: \$/);
  assert.match(source("lib/patient-alerts.ts"), /Por cobrar \$\{money\(owed\)\} por prestaciones realizadas/);
});
