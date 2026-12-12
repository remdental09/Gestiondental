import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {NizaTrace,traceHttp,traceFinding,recordNizaTrace,readNizaTraces,clearNizaTraces} from "../lib/live-diagnostic-trace.ts";
test("separa espera en cola, transporte HTTP y verificación",async()=>{
 let t=0;const trace=new NizaTrace("revise_existing_evolution",42,()=>t);
 await trace.run("write",async()=>{t+=60;return {status:200}},r=>traceHttp(r.status));
 await trace.run("post_read",async()=>{t+=10;return false},ok=>ok?"ok":"failed");
 const result=trace.finish(JSON.stringify({updated:false,message:"Paciente ficticio"}));
 assert.equal(result.points[0].ms,42);
 assert.equal(traceFinding(result).stage,"Relectura");
 assert.match(traceFinding(result).recommendation,/antes de repetir/);
 assert.doesNotMatch(JSON.stringify(result),/Paciente ficticio/);
});
test("el estado HTTP no equivale a guardado y excepción no se traga",async()=>{
 assert.equal(traceHttp(403),"http_4xx");assert.equal(traceHttp(503),"http_5xx");
 const trace=new NizaTrace("save_clinical_review",0);
 await assert.rejects(trace.run("http",async()=>{throw new Error("texto privado ficticio")}));
 const result=trace.finish("{}");
 assert.equal(result.points[1].code,"network_or_exception");
 assert.doesNotMatch(JSON.stringify(result),/texto privado/);
 const ok=new NizaTrace("create_appointment",0);
 await ok.run("http",async()=>200,traceHttp);
 assert.equal(ok.finish('{"saved":true}').points.at(-1).code,"uncertain");
});
test("no confunde espera de confirmación con fallo",()=>{
 const trace=new NizaTrace("save_clinical_review",0);
 assert.equal(traceFinding(trace.finish('{"needsVoiceConfirmation":true,"saved":false}')),null);
 assert.equal(new NizaTrace("unknown_tool",0).finish("{}"),null);
});
test("memoria acotada, sin persistencia clínica",()=>{
 clearNizaTraces();
 for(let i=0;i<110;i++)recordNizaTrace(new NizaTrace("list_agenda",i).finish('{"found":true}'));
 assert.equal(readNizaTraces().length,100);
 const t=new NizaTrace("list_agenda",0);for(let i=0;i<99;i++)t.add("http","ok");
 assert.ok(t.finish("{}").points.length<=32);
 clearNizaTraces();assert.equal(readNizaTraces().length,0);
});
test("instrumentación conectada al orquestador y vista técnica",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/niza-diagnostics.tsx",import.meta.url),"utf8");
 assert.match(panel,/new NizaTrace\(item.name,diagnosticStarted-enqueuedAt\)/);
 assert.match(panel,/trace.run\("post_read"/);
 assert.match(panel,/const finishedTrace=trace.finish\(output\)/);assert.match(panel,/recordNizaTrace\(finishedTrace\)/);
 assert.match(ui,/technical&&<details/);assert.match(ui,/niza-diagnostic-traces/);
});
