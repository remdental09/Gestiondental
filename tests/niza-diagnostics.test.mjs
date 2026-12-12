import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {diagnosticSample,appendDiagnosticSample,summarizeDiagnosticSamples,catalogDiagnostics,diagnosticGroups} from "../lib/live-diagnostics.ts";
import {operationPhase} from "../lib/live-orchestrator.ts";
const sample=(tool,value)=>diagnosticSample(tool,JSON.stringify(value),100);
test("distingue confirmación, guardado verificado y resultado sin verificar",()=>{
 assert.equal(sample("save_clinical_review",{needsVoiceConfirmation:true,saved:false}).outcome,"waiting");
 assert.equal(sample("save_clinical_review",{saved:true,verified:true}).outcome,"verified");
 assert.equal(sample("save_clinical_review",{saved:true}).outcome,"unverified");
 assert.equal(sample("save_clinical_review",{saved:true,verificationFailed:true}).outcome,"conflict");
 assert.equal(sample("save_clinical_review",{saved:true,partial:true}).outcome,"partial");
 assert.equal(sample("save_clinical_review",{saved:false}).outcome,"failed");
});
test("lectura visual no es escritura fallida y no inventa análisis",()=>{
 assert.equal(sample("review_patient_image",{retrieved:true,saved:false,analyzed:false}).outcome,"observed");
 assert.equal(sample("review_patient_image",{retrieved:false,analyzed:true}).outcome,"conflict");
 assert.equal(operationPhase({retrieved:true,saved:false,analyzed:false}),"observed");
 assert.equal(operationPhase({retrieved:false,saved:false}),"failed");
});
test("métricas solo contienen categoría, estado y duración; límite de 100",()=>{
 assert.equal(sample("tool_invented",{found:true}),null);
 const s=sample("get_patient_record",{found:true,patient:{name:"Paciente ficticio",id:8}});
 assert.deepEqual(s,{group:"records",outcome:"observed",ms:100});
 let rows=[];for(let i=0;i<120;i++)rows=appendDiagnosticSample(rows,s);
 assert.equal(rows.length,100);
 assert.equal(summarizeDiagnosticSamples(rows).find(x=>x.group==="records").count,100);
});
test("catálogo faltante no se informa como comprobado",()=>{
 const full=Object.values(diagnosticGroups).flat();
 assert.ok(catalogDiagnostics(full).every(row=>row.status==="ok"));
 assert.equal(catalogDiagnostics([]).find(row=>row.id==="periodontal").status,"error");
});
test("diagnóstico de servidor autenticado, sin llamadas de IA ni escrituras clínicas",()=>{
 const route=readFileSync(new URL("../app/api/live/diagnostics/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(route,/managesSpace\(user\)/);assert.match(route,/SELECT 1 AS ok/);
 assert.doesNotMatch(route,/\.run\(|fetch\(|INSERT|UPDATE|DELETE/);
 assert.match(panel,/recordNizaDiagnostic\(item.name,output/);assert.match(panel,/<NizaDiagnostics \/>/);
});
