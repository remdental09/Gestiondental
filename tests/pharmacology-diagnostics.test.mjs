import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PHARMA_TABLES,pharmaSchemaRow,pharmaCatalogRow,pharmaSyntheticChecks} from "../lib/pharmacology-diagnostics.ts";
import {diagnosticView} from "../lib/live-diagnostics.ts";
import {intelligentDiagnostics} from "../lib/live-diagnostic-intelligence.ts";
test("esquema ausente es advertencia, incompleto fallo y completo solo prueba metadatos",()=>{
 for(const [table,columns] of Object.entries(PHARMA_TABLES)){
  assert.equal(pharmaSchemaRow(table,[]).status,"warning");
  assert.equal(pharmaSchemaRow(table,["id"]).status,"error");
  assert.equal(pharmaSchemaRow(table,[...columns]).status,"ok");
 }
});
test("catálogo distingue función desactivada de registro incompleto",()=>{
 assert.equal(pharmaCatalogRow(false,[]).status,"untested");
 assert.equal(pharmaCatalogRow(true,["consult_vademecum"]).status,"error");
 assert.equal(pharmaCatalogRow(true,["consult_vademecum","consult_reviewed_regimen","assess_reviewed_regimen"]).status,"ok");
});
test("barreras sintéticas conservan restricciones y no certifican seguridad clínica",()=>{
 const rows=pharmaSyntheticChecks();
 assert.equal(rows.length,4);
 assert.ok(rows.every(row=>row.status==="ok"));
 const bad={...rows[0],status:"error"};
 assert.ok(intelligentDiagnostics([bad],[]).some(f=>f.priority==="critical"));
 const pending={id:"pharma_clinical_validation",label:"Validación clínica",status:"warning",detail:"Pendiente"};
 const view=diagnosticView([...rows,pending],false);
 assert.ok(view.rows.some(r=>r.id==="pharmacology"&&r.status==="warning"));
 assert.ok(!view.rows.some(r=>r.id==="pharma_reference_guard"));
});
test("diagnóstico solo consulta metadatos fijos y conserva autorización del panel",()=>{
 const server=readFileSync(new URL("../app/pharmacology-diagnostics.ts",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/live/diagnostics/route.ts",import.meta.url),"utf8");
 assert.match(server,/PRAGMA table_info/);
 assert.doesNotMatch(server,/SELECT|INSERT|UPDATE|DELETE|loadRxSnapshot|loadAnamnesis|issueReviewedRx/);
 assert.match(route,/managesSpace\(user\)/);assert.match(route,/diagnosticView\(rows,developer\)/);
 assert.match(route,/clinicalFunctions\(user.userId,\{vademecum:vademecumEnabled\}\)/);
});
