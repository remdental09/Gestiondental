import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {measureRelease,readLearning} from "../app/niza-learning-db.ts";
import {recordOperations} from "../app/niza-operations-db.ts";
import {decision} from "../scripts/niza-triage.mjs";
import {learningReport,releaseVerdict} from "../lib/niza-learning.ts";
import {spawnSync} from "node:child_process";

const now=Date.now(),a=now-7200000,b=now-3600000;
const sample=(build,errors,ms=1000,n=10)=>Array.from({length:n},(_,i)=>({
 id:crypto.randomUUID(),flow:crypto.randomUUID(),at:build+500,build,mode:"hands",platform:"pc",browser:"chrome",
 tool:"save_budget_draft",result:i<errors?"blocked":"verified",signal:i<errors?"context":"none",
 ms,requested:0,confirmed:0,checked:null,points:[]}));
function db(){
 const sql=new DatabaseSync(":memory:");
 for(const name of ["0083_niza_operations","0084_niza_release_metrics"]){
   const ddl=readFileSync(new URL("../drizzle/"+name+".sql",import.meta.url),"utf8");
   sql.exec(ddl);sql.exec(ddl);
 }
 return {prepare(q){
   const stmt=sql.prepare(q);
   return {first:()=>stmt.get(),bind:(...args)=>({run:()=>stmt.run(...args),all:()=>({results:stmt.all(...args)})})};
 },batch:queries=>queries.map(s=>s.all())};
}
async function pair(errors,ms,n){
 const d=db();
 await recordOperations(d,sample(a,3),now);
 await measureRelease(d,a,"a".repeat(40),a+1000);
 await recordOperations(d,sample(b,errors,ms,n),now);
 await measureRelease(d,b,"b".repeat(40),now);
 return [d,await readLearning(d,now)];
}
test("las versiones se identifican desde el Worker y se excluyen compilaciones ajenas",async()=>{
 const [d,r]=await pair(1,800,10);
 assert.equal(r.verdict,"candidate");assert.equal(r.releases.length,2);
 assert.equal(r.releases[0].adverse,1);assert.equal(r.releases[1].adverse,3);
 assert.equal(decision(r,true).passed,true);assert.equal(decision(r,false).passed,false);
 assert.equal(decision({...r,releases:[]},true).passed,false);
 await recordOperations(d,sample(now-1000,10),now);
 await measureRelease(d,now-1000,"nombre libre",now);
 await measureRelease(d,b,"b".repeat(40),now+10);
 assert.deepEqual(await readLearning(d,now),r);
 await measureRelease(d,now,"c".repeat(40),now+100);
 const next=await readLearning(d,now+110);
 assert.equal(next.verdict,"insufficient");assert.equal(next.releases.length,3);
 assert.equal(next.releases[1].verdict,"candidate");assert.equal(next.afterBuild,now);
});
test("la decisión bloquea más errores, lentitud, falta de datos y ausencia de mejora",async()=>{
 for(const [errors,ms,n,expect] of [[4,800,10,"regression"],[1,1100,10,"regression"],[0,500,9,"insufficient"],[3,1000,10,"unchanged"]]){
   const [,r]=await pair(errors,ms,n);
   assert.equal(r.verdict,expect);assert.equal(decision(r,true).passed,false);
   assert.equal(decision({...r,verdict:"candidate"},true).passed,false);
 }
});
test("un grupo que empeora veta una mejora en otro canal",()=>{
 const report=learningReport([...sample(a,3),...sample(b,1),...[...sample(a,0),...sample(b,1)].map(e=>({...e,mode:"text"}))]);
 assert.equal(releaseVerdict(report),"regression");
 assert.equal(releaseVerdict({...report,truncated:true}),"insufficient");
});
test("el comando de diagnóstico bloquea un retroceso incluso con las suites verdes",async()=>{
 const [,r]=await pair(4,800,10);
 const run=spawnSync(process.execPath,["--experimental-strip-types","scripts/niza-triage.mjs"],{env:{NODE_ENV:"test"},input:JSON.stringify(r),encoding:"utf8",timeout:30000});
 assert.equal(run.status,2,run.stderr);
 const result=JSON.parse(run.stdout);
 assert.equal(result.testsPassed,true);assert.equal(result.passed,false);assert.equal(result.autoPublish,false);
});
test("una versión con retroceso nunca sustituye la referencia aunque se publique otra",async()=>{
  const [d]=await pair(5,1200,10);
  const c=now-2000;
  await recordOperations(d,sample(c,4),now);
  await measureRelease(d,c,"c".repeat(40),now+1);
  const report=await readLearning(d,now+2);
  assert.equal(report.beforeBuild,a);assert.equal(report.afterBuild,c);
  assert.equal(report.verdict,"regression");
  assert.equal(report.releases[1].verdict,"regression");
});
