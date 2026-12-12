import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseRecoveryRequest,supervisedRecovery,recoveryActions} from "../lib/live-recovery.ts";
test("lista cerrada, confirmación explícita y rechazo de operaciones clínicas",()=>{
 for(const action of Object.keys(recoveryActions))assert.equal(parseRecoveryRequest({action,confirmed:true}),action);
 for(const raw of [{action:"save_clinical_review",confirmed:true},{action:"cancel_app_appointment",confirmed:true},{action:"__proto__",confirmed:true},{action:"recheck_db",confirmed:false},{action:"recheck_db",confirmed:true,patientId:7},{action:"recheck_db"},{action:"recheck_db",confirmed:"true"},null])assert.equal(parseRecoveryRequest(raw),null);
});
test("si la lectura responde no vuelve a ejecutarla",async()=>{
 let calls=0;
 const r=await supervisedRecovery("recheck_db",async()=>{calls++;return true;});
 assert.equal(calls,1);assert.equal(r.attempts,1);assert.equal(r.outcome,"already_ok");
});
test("fallo recuperado solo si la segunda comprobación responde",async()=>{
 let calls=0;
 const r=await supervisedRecovery("recheck_storage",async()=>++calls===2);
 assert.equal(calls,2);assert.equal(r.before,"failed");assert.equal(r.after,"ok");assert.equal(r.outcome,"check_recovered");
});
test("dos fallos nunca confirman recuperación ni se reintentan",async()=>{
 let calls=0;
 const r=await supervisedRecovery("refresh_catalog",async()=>{calls++;throw Error("detalle interno ficticio");});
 assert.equal(calls,2);assert.equal(r.outcome,"still_failed");
 assert.doesNotMatch(JSON.stringify(r),/detalle interno/);
});
test("ruta de recuperación protegida y aislada de acciones clínicas",()=>{
 const route=readFileSync(new URL("../app/api/live/diagnostic-recovery/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/niza-diagnostics.tsx",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/niza-diagnostic-recovery.tsx",import.meta.url),"utf8");
 assert.match(route,/isDeveloperEmail\(user.email/);assert.match(route,/parseRecoveryRequest\(raw\)/);
 assert.match(route,/new LiveOrchestrator\(\)/);assert.match(route,/clinicalChanges:false/);
 assert.doesNotMatch(route,/INSERT|UPDATE|DELETE|tools\/call|\/api\/clinical|\/api\/live\/action/);
 assert.match(panel,/technical&&<details/);assert.match(panel,/<NizaDiagnosticRecovery \/>/);
 assert.match(ui,/confirmed:true/);assert.match(ui,/Confirmar ejecución/);
});
