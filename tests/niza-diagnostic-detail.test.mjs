import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {recordOperations} from "../app/niza-operations-db.ts";
import {diagnosticMcp} from "../app/niza-learning-db.ts";
import {parseDetailArgs,detailJourneys} from "../app/niza-diagnostic-detail.ts";
const sql=p=>readFileSync(new URL("../drizzle/"+p,import.meta.url),"utf8");
function database(){
 const sqlite=new DatabaseSync(":memory:");
 sqlite.exec(sql("0083_niza_operations.sql"));sqlite.exec(sql("0087_niza_engine_health.sql"));sqlite.exec(sql("0084_niza_release_metrics.sql"));
 const db={prepare(q){const stmt=sqlite.prepare(q);return {bind(...values){return {all:()=>({results:stmt.all(...values)})};}}},batch:statements=>statements.map(s=>s.all())};
 return {sqlite,db};
}
const now=Date.now(),build=now-60000,flow=crypto.randomUUID(),otherFlow=crypto.randomUUID();
const event=(overrides={})=>({id:crypto.randomUUID(),flow,at:now-10000,build,platform:"ios",browser:"safari",mode:"hands",tool:"save_clinical_review",result:"blocked",signal:"context",ms:1200,requested:1,confirmed:0,checked:null,points:[{stage:"context",code:"blocked",ms:20}],...overrides});
const environment=db=>({DB:db,DEVELOPER_EMAILS:"dev@example.test",CLINIC_OWNERS:'{"dev@example.test":"developer-123"}'});
const request=(name,args,method="tools/call")=>new Request("https://example.test/mcp",{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method,params:{name,arguments:args}})});
const detail="read_niza_diagnostic_detail";

test("el nuevo permiso no amplía el token de lectura agregada y rechaza identidad ajena antes de consultar",async()=>{
 let reads=0;const env=environment({prepare(){reads++;throw Error("no consulta");}});
 const call=(name,args,owner="developer-123",permission=false,method="tools/call")=>diagnosticMcp(request(name,args,method),env,owner,permission);
 assert.deepEqual((await (await call(null,{},undefined,false,"tools/list")).json()).result.tools.map(t=>t.name),["read_niza_diagnostics"]);
 assert.deepEqual((await (await call(null,{},undefined,true,"tools/list")).json()).result.tools.map(t=>t.name),["read_niza_diagnostics",detail]);
 assert.equal((await call(detail,{},"other-owner",true)).status,403);
 for(const [args,permission] of [[{},false],[{sql:"SELECT * FROM patients"},true],[{filter:"nombre"},true],[{platform:"toString"},true],[{limit:6},true],[{flowPrefix:"abc%"},true],[{eventOffset:25},true]]){
   assert.ok((await (await call(detail,args,undefined,permission)).json()).error);
 }
 assert.ok((await (await call("save_budget_draft",{},undefined,true)).json()).error);
 assert.equal(reads,0);
});

test("consulta real de tablas técnicas con filtros, recorrido completo de ancla y proyección sin identificadores privados",async()=>{
 const {sqlite,db}=database();
 try{
  const start=event({tool:"find_patient",result:"identified",signal:"none",at:now-20000,points:[]}),failure=event(),other=event({flow:otherFlow,platform:"pc"});
  await recordOperations(db,[start,failure,other],now);
  sqlite.prepare("INSERT INTO niza_engine_health(at_ms,build,platform,engine,bytes,ms,tool_count,split,recovered,result) VALUES(?,?,?,?,?,?,?,?,?,?)").run(now-50,build,"ios","clinico",12345,200,58,0,0,"engine_timeout");
  let reads=0,night=0;
  const env={...environment({prepare(q){reads++;assert.match(q,/^SELECT /);assert.doesNotMatch(q,/\b(?:patients|notes|periodontal_exams)\b/);return db.prepare(q);}}),BUCKET:{get:async key=>{night++;assert.equal(key,"niza-sim/v2/real-night");return {size:500,json:async()=>({at:now,total:2,flows:1,excluded:0,proposals:1,truncated:false,patterns:[["save_clinical_review/blocked/context/context_changed",2],["PERSONAL_DATA",1]],private:"CLINICAL_SECRET"})};}}};
  const result=await (await diagnosticMcp(request(detail,{platform:"ios",action:"save_clinical_review",limit:1}),env,"developer-123",true)).json();
  assert.ok(result.result,JSON.stringify(result));const s=result.result.structuredContent;
  assert.equal(s.journeys.length,1);assert.equal(s.journeys[0].reference,flow.slice(0,8));
  assert.deepEqual(s.journeys[0].events.map(e=>e.tool),["find_patient","save_clinical_review"]);
  assert.equal(s.journeys[0].events[1].offsetMs,10000);assert.equal(s.engines.rows[0].failures,1);
  assert.equal(s.automejora.night.status,"available");assert.equal(s.automejora.night.report.truncated,true);assert.equal(night,1);assert.ok(reads>0);
  for(const hidden of [flow,otherFlow,start.id,failure.id,other.id,"developer-123","dev@example.test","CLINICAL_SECRET","PERSONAL_DATA"]) assert.ok(!JSON.stringify(s).includes(hidden));
 }finally{sqlite.close();}
});

test("las páginas conservan orden y anuncian truncamiento, sin repetir efectos clínicos",async()=>{
 const {sqlite,db}=database();try{
  await recordOperations(db,Array.from({length:26},(_,i)=>event({at:now-50000+i})),now);
  const args=parseDetailArgs({flowPrefix:flow.slice(0,8)});
  const first=await detailJourneys(db,args,now);assert.equal(first.journeys[0].events.length,25);assert.equal(first.journeys[0].nextEventOffset,25);
  const next=await detailJourneys(db,parseDetailArgs({flowPrefix:flow.slice(0,8),eventOffset:25}),now);
  assert.equal(next.journeys[0].events.length,1);assert.equal(next.journeys[0].partial,true);assert.equal(next.journeys[0].nextEventOffset,null);
 }finally{sqlite.close();}
});

test("metadatos visuales exclusivamente personales y sin abrir capturas ni enseñanzas",async()=>{
 const {ownVisualStatus}=await import('../app/niza-diagnostic-detail.ts');
 const {budgetPdfDigest}=await import('../lib/budget-document-proof.ts');
 const digest=v=>budgetPdfDigest(new TextEncoder().encode(JSON.stringify(v)));
 const base=await digest(["developer-123","developer-123"]),both=await Promise.all([digest(["visual-v1",base]),digest(["visual-lessons-v1",base])]);
 const at=Date.now(),id=crypto.randomUUID(),day=new Date(at).toISOString().slice(0,10);
 const bucket={list:async({prefix})=>{
  assert.ok(both.some(scope=>prefix.endsWith("/"+scope+"/")),"solo espacio personal autenticado");
  return {objects:prefix.includes(day)?[{key:prefix+at+"-"+id}]:[],truncated:false};
 },get(){throw Error("no abrir contenido");}};
 const status=await ownVisualStatus(bucket,"secret-test-only-not-credential", "developer-123",at);
 assert.equal(status.status,"available");assert.equal(status.backups,1);assert.equal(status.lessons,1);
 assert.doesNotMatch(JSON.stringify(status),new RegExp(id));
 for(const s of both)assert.ok(!JSON.stringify(status).includes(s));
});
