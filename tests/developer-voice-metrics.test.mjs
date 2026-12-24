import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {developerVoiceMetrics} from "../lib/developer-voice-metrics.ts";

test("Uso por cuenta, desarrolladores, cuentas sin uso y consumo sin perfil",async()=>{
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(`
   CREATE TABLE app_users(owner_id TEXT PRIMARY KEY,email TEXT,google_name TEXT);
   CREATE TABLE clinician_profiles(owner_id TEXT PRIMARY KEY,email TEXT,first_name TEXT,last_name TEXT);
   CREATE TABLE niza_allocations(owner_id TEXT PRIMARY KEY);
   CREATE TABLE ai_usage(owner_id TEXT,day TEXT,calls INTEGER,input_tokens INTEGER,output_tokens INTEGER);
   CREATE TABLE live_session_usage(session_id TEXT,owner_id TEXT,day TEXT,active_seconds INTEGER,standby_seconds INTEGER,estimated_cost_micros INTEGER,billable_seconds INTEGER);
   CREATE TABLE live_session_efficiency(session_id TEXT,owner_id TEXT,speech_seconds INTEGER,work_seconds INTEGER,quiet_seconds INTEGER);
   INSERT INTO app_users VALUES('personal-a','A@example.invalid','A'),('personal-b','b@example.invalid','B'),('normal','other@example.invalid','Otro');
   INSERT INTO clinician_profiles VALUES('personal-a','a@example.invalid','Uno','Prueba'),('no-usage','c@example.invalid','Dos','Prueba');
   INSERT INTO niza_allocations VALUES('personal-a');
   INSERT INTO live_session_usage VALUES('s1','personal-a','2026-12-01',150,6,127000,156),('ss','personal-a','2026-12-01',10,0,8000,10),('s2','personal-b','2026-11-25',100,4,90000,104),('s3','normal','2026-12-01',999,0,0,999),('s4','personal-a','2026-11-24',100,0,0,100);
   INSERT INTO ai_usage VALUES('personal-a','2026-12-01',4,100,15),('orphan','2026-12-01',1,2,3);
   INSERT INTO live_session_efficiency VALUES('s1','personal-a',65,25,10),('s1','normal',888,1,0);
  `);
  const adapter={prepare:sql=>({bind:(...args)=>({all:async()=>({results:db.prepare(sql).all(...args)})})})};
  const report=await developerVoiceMetrics(adapter,"a@example.invalid; B@example.invalid","2026-12-01");
  const [orphan,a,b,c,other]=report.accounts;
  assert.equal(report.accounts.length,5);assert.ok(a.developer&&b.developer);assert.equal(other.developer,false);
  assert.equal(a.today.active,160);assert.equal(a.week.speech,65);assert.equal(a.week.sessions,2);
  assert.equal(a.month.standby,6);assert.equal(a.today.micros,135000);assert.equal(a.today.measured,1);
  assert.equal(b.week.active,100);assert.equal(b.week.measured,0);assert.equal(b.month.sessions,0);
  assert.equal(c.week.sessions,0);assert.equal(other.month.seconds,999);assert.equal(orphan.month.calls,1);
  assert.equal(report.totals.month.seconds,1165);assert.equal(report.totals.month.input,102);
  assert.equal(report.totals.today.output,18);assert.equal(report.totals.last30.sessions,5);
  assert.doesNotMatch(JSON.stringify(report),/personal-|orphan|session_id|owner_id/);
 }finally{db.close();}
});

test("El desglose global solo se entrega en la vista de desarrollador autorizada",async()=>{
 const require=createRequire(import.meta.url);
 const {build}=createRequire(require.resolve("wrangler"))("esbuild");
 const bundle=await build({entryPoints:["app/api/live/usage/route.ts"],bundle:true,platform:"node",format:"esm",write:false,plugins:[{
  name:"fixture",setup(b){
   b.onResolve({filter:/^(cloudflare:workers|@\/app\/)/},()=>({path:"fixture",namespace:"mock"}));
   b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
    export const env={DEVELOPER_EMAILS:"dev@example.invalid",DB:{prepare:sql=>({bind:()=>({first:async()=>null,all:async()=>({results:[]})})})}};
    export const getChatGPTUser=()=>globalThis.__testUsageUser, personalIdOf=()=>"personal", readLiveCredit=async()=>null;
    export const trackAi=()=>{},saveLiveCredit=()=>{},isAllocatedSession=()=>false;
   `}));
  }
 }]});
 const {GET}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
 const get=(params="?view=developer")=>GET(new Request("https://test.invalid/api/live/usage"+params));
 try {
  assert.equal((await get()).status,401);
  globalThis.__testUsageUser={userId:"normal",email:"other@example.invalid"};
  assert.equal((await get()).status,403);
  assert.equal((await (await get("")).json()).accountUsage,undefined);
  globalThis.__testUsageUser={userId:"dev",email:"dev@example.invalid"};
  assert.equal((await (await get("")).json()).accountUsage,undefined);
  const res=await get();assert.equal(res.status,200);
  assert.deepEqual((await res.json()).accountUsage.accounts,[]);
 }finally{delete globalThis.__testUsageUser;}
});
