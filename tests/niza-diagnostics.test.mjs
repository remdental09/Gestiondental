import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {diagnosticSample,appendDiagnosticSample,summarizeDiagnosticSamples,catalogDiagnostics,diagnosticGroups,basicDiagnostics,diagnosticView} from "../lib/live-diagnostics.ts";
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
 const developer=readFileSync(new URL("../components/niza-developer-panel.tsx",import.meta.url),"utf8");
 assert.match(developer,/<NizaDiagnostics canDevelop=\{true\}\/>/);
 assert.match(route,/if\(wantsDeveloper\?!allowedDeveloper:!managesSpace\(user\)\)/);
});

test("usuarios reciben solo estados simples, sin detalles técnicos ni latencias",()=>{
 const rows=[
 {id:"db",label:"D1",status:"error",detail:"detalle interno no público",ms:70},
 {id:"live",label:"GPT Live",status:"warning",detail:"clave configurada",ms:30},
 {id:"images",label:"images",status:"ok",detail:"herramientas registradas",ms:12},
 ];
 const user=diagnosticView(rows,false);
 assert.equal(user.mode,"user");
 assert.equal(user.rows.find(row=>row.id==="service").status,"error");
 assert.equal(user.rows.find(row=>row.id==="calendar").status,"untested");
 assert.ok(user.rows.every(row=>!Object.hasOwn(row,"ms")));
 assert.doesNotMatch(JSON.stringify(user),/detalle interno|clave configurada|D1|GPT Live/);
 const dev=diagnosticView(rows,true);
 assert.equal(dev.mode,"developer");assert.deepEqual(dev.rows,rows);
 assert.deepEqual(dev.basic,basicDiagnostics(rows));
});
test("el servidor decide el permiso y la interfaz también lo exige",()=>{
 const route=readFileSync(new URL("../app/api/live/diagnostics/route.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/niza-diagnostics.tsx",import.meta.url),"utf8");
 assert.match(route,/isDeveloperEmail\(user.email/);
 assert.match(route,/diagnosticView\(rows,developer\)/);
 assert.match(ui,/canDevelop&&serverDeveloper/);
 assert.match(ui,/technical&&<details/);
});

test("producción autoriza exactamente los dos desarrolladores definidos",async()=>{
 const {isDeveloperEmail,developerEmails}=await import("../lib/developer-dashboard.ts");
 const config=readFileSync(new URL("../wrangler.cloudflare.jsonc",import.meta.url),"utf8");
 const raw=config.match(/"DEVELOPER_EMAILS"\s*:\s*"([^"]+)"/)?.[1];
 assert.ok(raw);
 assert.deepEqual([...developerEmails(raw)].sort(),["aleretamal@gmail.com","remdental09@gmail.com"]);
 assert.equal(isDeveloperEmail("remdental09@gmail.com",raw),true);
 assert.equal(isDeveloperEmail("aleretamal@gmail.com",raw),true);
 assert.equal(isDeveloperEmail("usuario@example.com",raw),false);
});
