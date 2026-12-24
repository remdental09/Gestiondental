import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {recordOperations} from "../app/niza-operations-db.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const event=(overrides={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"android",mode:"hands",browser:"chrome",
  tool:"mark_teeth",result:"verified",signal:"none",ms:1190,requested:2,confirmed:2,checked:2,points:[{stage:"post_read",code:"ok",ms:600}],...overrides});
function database(){
  const sqlite=new DatabaseSync(":memory:");
  const sql=read("drizzle/0083_niza_operations.sql");
  sqlite.exec(sql);sqlite.exec(sql);sqlite.exec(read("drizzle/0084_niza_release_metrics.sql"));
  return {prepare(query){
    const stmt=sqlite.prepare(query);
    return {bind(...values){return {all:()=>({results:stmt.all(...values)})};}};
  },batch:statements=>statements.map(s=>s.all()),close:()=>sqlite.close()};
}
import {ClinicalMonitor,ReportQueue,withDiagnostic,diagnosticNotice} from "../lib/niza-operation-client.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {diagnosticMcp} from "../app/niza-learning-db.ts";

const build=Date.now()-2000;
test("la relectura confirma solo el desenlace concreto, no el lote ni un conflicto",async()=>{
  const db=database(),e=event({build,result:"blocked",signal:"context"});
  const ack=await recordOperations(db,[e]);
  assert.deepEqual(ack,[{id:e.id,result:e.result}]);
  assert.deepEqual(await recordOperations(db,[{...e,result:"failed"}]),[]);
  assert.deepEqual(await recordOperations(db,[{...e,confirmed:0,checked:0}]),[]);
  for(const [receipt,expected] of [[true,"pending"],[[],"pending"],[[{id:e.id,result:"running"}],"pending"],[ack,"verified"]]){
    const q=new ReportQueue(async()=>receipt);q.push(e);
    const message=JSON.parse(await withDiagnostic('{"saved":false}',e));
    assert.equal(message.saved,false);
    assert.equal(message.nizaDiagnostic.registration,expected);
    q.stop();
  }
  const q=new ReportQueue(async()=>false);q.push(e);
  assert.equal(JSON.parse(await withDiagnostic('{}',e,1)).nizaDiagnostic.registration,"pending");q.stop();
  db.close();
});
test("acuse demorado actualiza el aviso sin ejecutar otra acción",async()=>{
  let send;const notices=[],e=event({result:"blocked",signal:"unknown"});
  const q=new ReportQueue(()=>new Promise(resolve=>{send=resolve;}));
  q.push(e);diagnosticNotice(e,text=>notices.push(text));
  assert.match(notices[0],/sin determinar.*pendiente/);
  send([{id:e.id,result:e.result}]);await new Promise(resolve=>setImmediate(resolve));
  assert.match(notices[1],/Registrado en el Centro/);q.stop();
});
test("reproducción sintética de señales de contexto, destinatario e interrupción",()=>{
  const events=[],m=new ClinicalMonitor(e=>events.push({...e,build}));
  for(const tool of ["open_patient_record","open_patient_record","open_patient_record","structure_clinical_evolution","digest_send","fill_clinical_document"]){
    const op=m.begin(tool,"hands",performance.now(),()=>[],42);
    if(tool==="fill_clinical_document")op.interrupt("closed");
    else if(tool==="digest_send"){op.step("recipient","failed");op.finish({sent:false,error:"PRIVADO"});}
    else{op.step("context","blocked");op.finish({blocked:true,error:"PRIVADO"});}
  }
  const report=learningReport(events);
  assert.equal(report.failures[0].flows,1);
  assert.equal(report.failures[0].count,3);
  assert.equal(report.failures.length,4);
  assert.equal(report.blind,4);
  assert.ok(report.failures.some(p=>p.signal==="recipient"&&p.result==="mail_failed"));
  assert.doesNotMatch(JSON.stringify(report),/PRIVADO|[0-9a-f]{8}-/);
});
test("detecta órdenes omitidas de consulta sin retener el texto",()=>{
  for(const text of ["lista mis presupuestos","busca el arancel","muéstrame los borradores"]){
    const events=[],m=new ClinicalMonitor(e=>events.push(e));
    m.intent.heard(1,"text",text);m.intent.reply("Listo",true);m.stop("closed");
    assert.equal(events.at(-1)?.result,"unsupported_claim",text);
  }
});
test("solo evidencia verificada, nunca una espera, un éxito verbal ni una parada voluntaria",()=>{
  const rows=["verified","correction","omitted","waiting","intent_met","blocked","cancelled"].map(result=>event({build,result,signal:result==="blocked"?"human_stop":"none"}));
  const r=learningReport([...rows,event({build,points:[{stage:"PRIVADO",ms:1,code:"ok"}]})]);
  assert.deepEqual(r.comparisons[0].after,{verified:1,met:0,negative:2,neutral:4,success:33.3,meanMs:1190,flows:3,attempts:3,retries:0});
  assert.equal(r.comparisons[0].trend,"insufficient");
  assert.equal(r.excluded,1);assert.equal(r.verified.length,1);
  assert.doesNotMatch(JSON.stringify(r),/PRIVADO/);
});
test("compara versiones solo con recorridos independientes, mismo canal y sin muestra truncada",()=>{
  const sample=Array.from({length:10},(_,i)=>[event({build:build-1,result:i<5?"failed":"verified"}),event({build})]).flat();
  const trend=rows=>learningReport(rows).comparisons[0].trend;
  assert.equal(trend(sample),"candidate");
  assert.equal(learningReport(sample,true).comparisons[0].trend,"insufficient");
  assert.equal(trend(sample.map(e=>({...e,flow:sample[0].flow}))),"insufficient");
  assert.equal(trend(sample.map(e=>e.build===build?{...e,mode:"text"}:e)),"insufficient");
  assert.equal(trend(sample.map(e=>e.build===build?{...e,ms:2000}:e)),"regression");
});
test("MCP de desarrollo solo permite consultas SELECT fijas y rechaza identidad ajena, parámetros y escrituras",async()=>{
  const db=database(),e=event({build});await recordOperations(db,[e]);let reads=0;
  const env={DB:{prepare(q){reads++;assert.match(q,/^SELECT /);assert.match(q,/FROM niza_(operations|release_metrics) /);return db.prepare(q);}},
    DEVELOPER_EMAILS:"dev@example.test",CLINIC_OWNERS:'{"dev@example.test":"developer-123"}'};
  const call=(args={},name="read_niza_diagnostics",owner="developer-123")=>diagnosticMcp(new Request("https://example.test/mcp",{method:"POST",body:JSON.stringify({id:1,jsonrpc:"2.0",method:"tools/call",params:{name,arguments:args}})}),env,owner);
  assert.equal((await call({},undefined,"other-owner")).status,403);
  assert.ok((await (await call({sql:"SELECT 1"})).json()).error);
  assert.ok((await (await call({},"save_budget_draft")).json()).error);assert.equal(reads,0);
  const result=await (await call()).json();assert.equal(reads,2);
  assert.equal(result.result.structuredContent.verified.length,1);
  for(const secret of [e.id,e.flow,"developer-123","dev@example.test"])assert.ok(!JSON.stringify(result).includes(secret));
  db.close();
});
test("una consulta real de aranceles con o sin resultados tiene evidencia",()=>{
  for(const results of [[],[{label:"PRIVADO"}]]){
    const events=[],m=new ClinicalMonitor(e=>events.push(e));
    m.intent.heard(2,"text","busca el arancel");
    m.begin("search_budget_tariffs","text",performance.now()+50,()=>[]).finish({results});
    m.intent.reply("Listo",true);m.stop("closed");
    assert.equal(events.at(-1)?.result,"intent_met");assert.doesNotMatch(JSON.stringify(events),/PRIVADO/);
  }
});
import {proposals} from "../scripts/niza-triage.mjs";
test("el agente limita los casos a pruebas locales y nunca ejecuta comandos del informe",()=>{
  const report=learningReport([event({build,tool:"open_patient_record",result:"blocked",signal:"context"})]);
  report.failures[0].test="PRIVADO";
  report.failures.push({...report.failures[0],tool:"toString"},{...report.failures[0],signal:"PRIVADO"});
  const plans=proposals(report);
  assert.equal(plans.length,1);assert.equal(plans[0].test,"tests/niza-record-opening.test.mjs");
  assert.doesNotMatch(JSON.stringify(plans),/PRIVADO/);
});
test("el cumplimiento de una orden se mide aparte y nunca acredita una escritura",()=>{
  const r=learningReport(["intent_met","omitted"].map(result=>event({build,tool:"intent_review",result})));
  assert.equal(r.comparisons[0].after.success,50);assert.equal(r.comparisons[0].after.met,1);
  assert.equal(r.verified.length,0);assert.equal(r.failures.length,1);
});

test("cuatro reintentos del mismo bloqueo no convierten 90% en 64,3%",()=>{
  const at=Date.now()-1000;
  const rows=Array.from({length:10},(_,i)=>[build-1,build].map(b=>
    event({at,build:b,tool:"save_budget_draft",...(i===0?{result:"blocked",signal:"permission"}:{})}))).flat();
  const repeat=Array.from({length:4},(_,i)=>({...rows[1],id:crypto.randomUUID(),at:at+i+1}));
  const report=learningReport([...rows,...repeat]);
  const {after,trend}=report.comparisons[0];
  assert.equal(trend,"unchanged");
  assert.equal(after.success,90);
  assert.equal(after.negative,1);
  assert.equal(after.retries,4);
  assert.equal(after.attempts,14);
  assert.equal(report.failures[0].count,5);
  assert.equal(report.failures[0].flows,1);
  assert.equal(learningReport([...rows,event({...rows[1],flow:crypto.randomUUID()})]).comparisons[0].trend,"regression");
});

test("último desenlace por versión, empate conservador y espera neutra sin depender del orden",()=>{
  const at=Date.now()-1000,flow=crypto.randomUUID();
  const failed=event({at,build,flow,result:"blocked"});
  const ok=event({at:at+1,build,flow,ms:300});
  const rows=[failed,ok,event({build,flow,at:at+2,result:"waiting"}),event({build:build-1,flow,at})];
  for(const input of [rows,[...rows].reverse()]){
    const {before,after}=learningReport(input).comparisons[0];
    assert.equal(before.success,100);
    assert.equal(after.success,100);
    assert.equal(after.meanMs,300);
    assert.equal(after.neutral,1);
    assert.equal(after.retries,1);
    for(const delta of [0,1]){
      const last={...failed,at:ok.at+delta};
      assert.equal(learningReport([last,ok]).comparisons[0].after.success,0);
      assert.equal(learningReport([ok,last]).comparisons[0].after.success,0);
    }
  }
});
