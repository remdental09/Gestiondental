import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {spawnSync} from "node:child_process";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {diagnosticMcp} from "../app/niza-learning-db.ts";
import {recordOperations} from "../app/niza-operations-db.ts";
import {proposals} from "../scripts/niza-triage.mjs";
import {readDiagnostics} from "../scripts/niza-read-diagnostics.mjs";
import {generate,installed} from "../scripts/niza-generate-proposal.mjs";

async function fixture(){
  const db=new DatabaseSync(":memory:");
  try{
    for(const file of ["0083_niza_operations","0084_niza_release_metrics"])
      db.exec(readFileSync(new URL("../drizzle/"+file+".sql",import.meta.url),"utf8"));
    const api={prepare(sql){const stmt=db.prepare(sql);return {bind:(...args)=>({all:()=>({results:stmt.all(...args)})})}},batch:qs=>qs.map(q=>q.all())};
    const build=Date.now()-60000;
    for(let i=0;i<2;i++)for(const loop of [true,false]){
      const events=[],monitor=new ClinicalMonitor(e=>events.push({...e,build,platform:"android"}));
      monitor.intent.voiceSession("hands");monitor.intent.heard(1,"hands","Guarda el presupuesto");
      if(loop){
        for(let n=0;n<3;n++)monitor.begin("get_budget_operation_status","hands",performance.now(),()=>[]).finish({ok:true,openDrafts:[{draftId:"d2",total:85000}]});
      }else{
        const op=monitor.begin("save_budget_draft","hands",performance.now(),()=>[]);
        op.step("pre_read","ok");op.step("write","failed");
        op.finish({ok:false,saved:false,message:"Prestación 1: falta el nombre de la prestación.",title:"PRIVADO"});
      }
      monitor.stop("closed");await recordOperations(api,events);
    }
    const env={DB:api,DEVELOPER_EMAILS:"dev@example.test",CLINIC_OWNERS:'{"dev@example.test":"developer-123"}'};
    const report=await readDiagnostics("synthetic",async(url,init)=>{
      assert.equal(url,"https://speakdent.cl/niza-mcp");
      assert.equal(init.redirect,"error");
      return diagnosticMcp(new Request(url,init),env,"developer-123");
    });
    assert.doesNotMatch(JSON.stringify(report),/PRIVADO|developer-123/);
    return report;
  }finally{db.close();}
}
function run(input,synthetic,extra=[]){
  const proc=spawnSync(process.execPath,["--experimental-strip-types","scripts/niza-triage.mjs",...(synthetic?["--synthetic"]:[]),...extra],
    {env:{NODE_ENV:"test"},input:JSON.stringify(input),encoding:"utf8",timeout:90000});
  assert.equal(proc.status,2,proc.stderr+proc.stdout.slice(-400));
  const r=JSON.parse(proc.stdout);
  assert.equal(r.autoPublish,false);assert.equal(r.passed,false);
  return r.generated;
}
test("MCP local → dos patrones de presupuesto → parches con la misma regresión antes y después",async()=>{
  const report=await fixture();
  assert.equal(report.incidents.loops,2);
  const both=run(report,true);
  const ids=["budget-missing-name","budget-status-loop"];
  for(const id of ids.filter(installed)){
    assert.equal(generate(id).status,"already_present");
    assert.ok(readFileSync(new URL("./niza-auto-"+id+".test.mjs",import.meta.url),"utf8").includes("regresion-"+id));
  }
  assert.deepEqual(both.map(p=>p.id).sort(),ids.filter(id=>!installed(id)));
  for(const p of both){
    assert.equal(p.fixed,true);assert.equal(p.before.failed,1);
    assert.deepEqual(p.before.failedNames,["regresion-"+p.id]);
    assert.equal(p.after.passed,p.before.total);
    assert.ok(p.test.includes("regresion-"+p.id)&&p.patch.includes("+++ b/"+p.target));
  }
  const first=run(report,false);
  assert.equal(first.length,Math.min(1,both.length));
  if(!first.length)return;
  const second=run(report,false,["--open="+first[0].id]);
  assert.equal(second.length,both.length-1);assert.notEqual(second[0]?.id,first[0].id);
});
test("otra orden, otro motivo, señal incompleta o texto arbitrario no seleccionan una corrección",async()=>{
  const r=await fixture();
  for(const f of r.failures){
    f.test="PRIVADO";f.reason="missing_amount";
    f.stages=f.stages.map(s=>s.replace("want_save_budget","want_save_evolution"));
  }
  assert.ok(proposals(r).every(p=>!p.repair));
  assert.doesNotMatch(JSON.stringify(proposals(r)),/PRIVADO/);
  assert.throws(()=>generate("../PRIVADO"));
  const input=await fixture();
  for(const f of input.failures)f.flows=1;
  assert.equal(run(input,false).length,0);
  assert.equal(run({...input,truncated:true},true).length,0);
});
test("el cliente no consulta herramientas clínicas ni acepta sesiones sin permiso",async()=>{
  await assert.rejects(readDiagnostics(""),/autorización/);
  await assert.rejects(readDiagnostics("fake",async()=>new Response(null,{status:401})),/401/);
  let requests=0;
  await assert.rejects(readDiagnostics("fake",async()=>{requests++;
    return Response.json({id:1,jsonrpc:"2.0",result:{serverInfo:{name:"clinical"}}});}),/no es de diagnóstico/);
  assert.equal(requests,1);
});
