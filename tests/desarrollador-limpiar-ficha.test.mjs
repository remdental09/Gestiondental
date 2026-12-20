import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeResetName, PATIENT_RESET_STEPS, resetNameMatches } from "../lib/developer-reset-patient.ts";

test("resetNameMatches compara nombres normalizados sin tildes ni espacios extra", () => {
  assert.equal(normalizeResetName("  Ana   Pérez  Guzmán "), "ana perez guzman");
  assert.equal(resetNameMatches("ANA PEREZ GUZMAN", "Ana Pérez Guzmán"), true);
  assert.equal(resetNameMatches("ANA PEREZ GUZMAN", "Otra Persona"), false);
  assert.equal(resetNameMatches("", ""), false);
});

test("PATIENT_RESET_STEPS elimina tablas hijas antes que padres y conserva datos personales", () => {
  const indexOf = (table) => PATIENT_RESET_STEPS.findIndex((step) => step.table === table);
  const tables = PATIENT_RESET_STEPS.map((step) => step.table);

  assert.ok(indexOf("evolution_diagnoses") >= 0 && indexOf("evolution_diagnoses") < indexOf("evolutions"));
  assert.ok(indexOf("evolution_pieces") >= 0 && indexOf("evolution_pieces") < indexOf("evolutions"));
  assert.ok(indexOf("evolution_authors") >= 0 && indexOf("evolution_authors") < indexOf("evolutions"));
  assert.ok(indexOf("audit_note_claims") >= 0 && indexOf("audit_note_claims") < indexOf("evolutions"));
  for(const table of ["payment_schedule_allocations","payment_schedule_installments","payment_schedules","payment_adjustments"])
    assert.ok(indexOf(table)>=0 && indexOf(table)<indexOf("payments"),table);
  assert.ok(indexOf("payment_schedule_allocations")<indexOf("payment_schedule_installments"));
  assert.ok(indexOf("payment_schedule_installments")<indexOf("payment_schedules"));
  assert.ok(indexOf("payment_allocations") >= 0 && indexOf("payment_allocations") < indexOf("payments"));
  assert.ok(indexOf("payments") >= 0 && indexOf("payments") < indexOf("budgets"));
  assert.ok(indexOf("budget_authors") >= 0 && indexOf("budget_authors") < indexOf("budgets"));
  assert.ok(indexOf("consent_signatures") >= 0 && indexOf("consent_signatures") < indexOf("patient_documents"));
  assert.ok(indexOf("implant_periimplant_assessments") >= 0 && indexOf("implant_periimplant_assessments") < indexOf("implants"));
  assert.ok(indexOf("drive_attachment_files") >= 0 && indexOf("drive_attachment_files") < indexOf("clinical_images"));

  assert.equal(tables.includes("patients"), false);
  assert.equal(tables.includes("patient_addresses"), false);
  assert.equal(tables.includes("patient_profiles"), false);

  // Los borradores de presupuesto (y la memoria operativa de Niza) también se limpian; esas tablas llaman space_id al espacio.
  assert.ok(indexOf("budget_drafts") >= 0 && indexOf("budget_operation_context") >= 0);
  for (const step of PATIENT_RESET_STEPS) {
    if (step.table === "budget_drafts" || step.table === "budget_operation_context") {
      assert.match(step.sql, /space_id = \?1/, `${step.table} debe filtrar por espacio`);
      assert.match(step.sql, /patient_id = \?2|'\$\.patientId'\) END = \?2/, `${step.table} debe filtrar por paciente`);
      continue;
    }
    assert.match(step.sql, /owner_id = \?1/, `${step.table} debe filtrar por owner_id`);
    assert.match(step.sql, /patient_id = \?2/, `${step.table} debe filtrar por patient_id`);
  }
});

test("la ruta /api/desarrollador/limpiar-ficha restringe el acceso a DEVELOPER_EMAILS", () => {
  const routeSrc = readFileSync(new URL("../app/api/desarrollador/limpiar-ficha/route.ts", import.meta.url), "utf8");
  assert.match(routeSrc, /isDeveloperEmail/);
  assert.match(routeSrc, /resetNameMatches/);
  assert.match(routeSrc, /UPDATE patients SET reason = 'Evaluación'/);
});
