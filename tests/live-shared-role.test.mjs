import test from "node:test";
import assert from "node:assert/strict";
import { canUseLiveSharedWrite, liveSharedAuditKind } from "../lib/live-shared-role.ts";
import { isFdiTooth } from "../lib/tooth-numbering.ts";

test("las escrituras compartidas funcionan para dentistas y conservan el límite de autoría", () => {
  for (const name of ["update_patient_contact", "set_tooth_status", "set_tooth_surface", "save_periodontal_exam"]) {
    for (const role of ["titular", "admin", "dentista"]) assert.equal(canUseLiveSharedWrite(role, name), true);
    for (const role of ["recepcion", "asistente", "", "otro"]) assert.equal(canUseLiveSharedWrite(role, name), false);
  }
  for (const name of ["append_clinical_evolution", "save_budget_draft", "delete_patient", "unknown"])
    assert.equal(canUseLiveSharedWrite("dentista", name), false);
});
test("solo se auditan escrituras compartidas verificadas", () => {
  assert.equal(liveSharedAuditKind("set_tooth_surface", { saved: true, verified: true }), "niza.clinica.set_tooth_surface");
  for (const result of [null, {}, {saved:true}, {saved:true,verified:true,error:"falló"}])
    assert.equal(liveSharedAuditKind("set_tooth_surface", result), null);
  assert.equal(liveSharedAuditKind("append_clinical_evolution", {saved:true,verified:true}), null);
});
test("numeración FDI completa para la escritura por voz", () => {
  for (let q=1;q<=8;q++) for(let p=1;p<=(q<=4?8:5);p++) assert.equal(isFdiTooth(q*10+p),true);
  for (const tooth of [10,19,49,56,80,86,99]) assert.equal(isFdiTooth(tooth),false);
});
