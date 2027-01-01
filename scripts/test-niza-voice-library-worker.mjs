// Ruta, cifrado, permiso y ensayo nocturno con D1 y R2 locales. Identidad, catálogo y proveedor simulados.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {packRecording,readRecording} from "../lib/niza-audio-incident.ts";
import {recordOperations} from "../app/niza-operations-db.ts";
import {purgeLibrary,replayNight} from "../app/niza-replay.ts";
const require=createRequire(import.meta.url),{Miniflare}=createRequire(require.resolve("wrangler"))("miniflare"),{build}=createRequire(require.resolve("wrangler"))("esbuild");
const {outputFiles:[worker]}=await build({stdin:{contents:`import {POST} from "./app/api/live/voice-library/route";export default {fetch:r=>POST(r)};`,
  loader:"ts",resolveDir:process.cwd()},bundle:true,format:"esm",write:false,external:["cloudflare:workers","node:*"],plugins:[{name:"identity",setup(b){
    b.onResolve({filter:/app\/chatgpt-auth$/},()=>({path:"auth",namespace:"fixture"}));
    b.onResolve({filter:/live-clinical(\.ts)?$/},()=>({path:"catalog",namespace:"fixture"}));
    b.onLoad({filter:/auth/,namespace:"fixture"},()=>({contents:`import {env} from "cloudflare:workers";
      export const getChatGPTUser=()=>({userId:env.PERSON,personalId:env.PERSON,email:env.EMAIL,role:env.ROLE});
      export const personalIdOf=u=>u.personalId,spaceRoleOf=u=>u.role,managesSpace=u=>u.role==="titular";`}));
    b.onLoad({filter:/catalog/,namespace:"fixture"},()=>({contents:`export const clinicalFunctions=async()=>[{name:"open_patient_record"}];`}));
  }}]});
const secret=crypto.randomUUID(),devs="uno@example.invalid,dos@example.invalid";
const as=(PERSON,EMAIL,ROLE="titular")=>({modules:true,script:worker.text,compatibilityDate:"2026-05-22",compatibilityFlags:["nodejs_compat"],
  d1Databases:{DB:"lib"},r2Buckets:{BUCKET:"lib"},bindings:{NIZA_INCIDENT_SECRET:secret,DEVELOPER_EMAILS:devs,CLINIC_OWNERS:JSON.stringify({"dos@example.invalid":"developer-two"}),PERSON,EMAIL,ROLE}});
const one=as("one","uno@example.invalid"),mf=new Miniflare(one);
try{
  const DB=await mf.getD1Database("DB"),BUCKET=await mf.getR2Bucket("BUCKET");
  for(const s of readFileSync("drizzle/0083_niza_operations.sql","utf8").split("--> statement-breakpoint"))await DB.exec(s.replace(/\n/g," ").trim());
  const post=(action,body={},token="",origin="https://t.test")=>mf.dispatchFetch("https://t.test/?action="+action,
    {method:"POST",body:body instanceof Blob?body:JSON.stringify(body),headers:{origin,"x-niza-grant":token}});
  const data=async(...a)=>(await post(...a)).json(),code=async(...a)=>(await post(...a)).status;
  const e=(o={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"ios",browser:"safari",mode:"hands",
    tool:"open_patient_record",result:"selected",signal:"none",ms:9,requested:0,confirmed:0,checked:null,points:[],...o});
  const clip=recoveryWave([new Int16Array(3200).fill(300)],3200);
  const pack=(event,links)=>packRecording({links,model:"gpt-live-1.2",event,live:"Texto privado",reference:"",origin:"",question:"",offer:"",final:true},{order:clip});
  assert.equal(await code("status",{},"","https://otro.test"),403);
  assert.deepEqual(await data("arm"),{off:true});
  assert.equal(await code("enable",{}),400);
  assert.equal(await code("enable",{consent:true}),200);
  const {grant,until}=await data("arm");assert.ok(grant&&until>Date.now());
  const good=e(),bad=e({tool:"mark_teeth",result:"blocked",signal:"context"}),ghost=e();
  await recordOperations(DB,[good,bad]);
  assert.equal(await code("store",pack(good)),403);
  assert.equal(await code("store",pack(ghost),grant),409);
  const link=({id,flow,at,tool,result})=>({id,flow,at,tool,result});
  assert.equal(await code("store",pack(good,[link(ghost)]),grant),409);
  assert.equal(await code("store",pack(good,[{...link(bad),result:"verified"}]),grant),409);
  assert.equal(await code("store",pack(good,[link(bad)]),grant),200);
  assert.equal(await code("store",pack(good),grant),409);
  const retry=body=>mf.dispatchFetch("https://t.test/?action=store",{method:"POST",body,
    headers:{origin:"https://t.test","x-niza-grant":grant,"x-niza-audio-retry":"1"}});
  assert.equal((await retry(pack(good,[link(bad)]))).status,200);
  assert.equal((await retry(pack(good))).status,409);
  assert.equal(await code("store",pack(bad),grant),200);
  const objectVersions=async()=>(await BUCKET.list()).objects.map(o=>[o.key,o.etag]);
  const beforeRead=await objectVersions();
  let s=await data("status");
  assert.equal(s.entries.length,2);assert.deepEqual(s.runs.map(r=>[r.id,r.manual]),[[good.id,false]]);
  assert.ok(!JSON.stringify(s).includes("Texto privado"));
  for(const o of (await BUCKET.list()).objects)
    assert.doesNotMatch(o.key+JSON.stringify(o.customMetadata??{})+Buffer.from(await (await BUCKET.get(o.key)).arrayBuffer()),/Texto privado|example\.invalid|RIFF/);
  const at=x=>({id:x.id,at:x.at});
  const opened=readRecording(new Uint8Array(await (await post("open",at(good))).arrayBuffer()),Date.now(),true);
  assert.deepEqual(await objectVersions(),beforeRead,"Consultar y abrir no deben crear ni modificar objetos");
  assert.equal(opened.info.live,"Texto privado");assert.deepEqual(opened.info.links,[link(bad)]);
  assert.equal(await code("goal",{...at(bad),expected:"inventada"}),400);
  assert.equal(await code("goal",{...at(bad),expected:"mark_teeth"}),200);
  // El otro desarrollador tiene su propio permiso y no ve estas grabaciones.
  await mf.setOptions(as("developer-two","dos@example.invalid"));
  assert.deepEqual(await data("arm"),{off:true});assert.equal((await data("status")).entries.length,0);
  assert.equal(await code("open",at(good)),404);assert.equal(await code("store",pack(good),grant),403);
  assert.equal(await code("status&developer=1"),403);
  assert.equal(await code("open&developer=2",at(good)),403);
  await data("enable",{consent:true});
  assert.equal(await code("store",pack(bad),(await data("arm")).grant),200);
  assert.equal(await code("open",at(bad)),200);
  await data("disable");
  await mf.setOptions(one);
  const shared=await data("status&developer=2");
  assert.deepEqual(shared.entries.map(x=>x.id),[bad.id]);
  assert.equal(await code("open&developer=2",at(bad)),200);
  assert.equal(await code("open&developer=2",at(good)),404);
  for(const action of ["delete","clear","enable","disable","goal","replay","store","arm"])
    assert.equal(await code(action+"&developer=2",at(bad)),403);
  await mf.setOptions(as("three","ajeno@example.invalid"));assert.equal(await code("status"),403);
  await mf.setOptions(as("one","uno@example.invalid","dentista"));assert.equal(await code("status"),403);
  // Ensayo nocturno: 03:05 de Chile, una sola vez, y solo cuando cambia la versión.
  let env={DB:await mf.getD1Database("DB"),BUCKET:await mf.getR2Bucket("BUCKET"),NIZA_INCIDENT_SECRET:secret,DEVELOPER_EMAILS:devs},night=Date.parse("2026-12-28T06:05:00Z"),heard=[];
  const rehearsal=async()=>async expected=>({tools:[{name:expected}],instructions:"",intelligence:{model:"m",reasoning:null}});
  const lab=async(_k,_o,pcm,kind)=>{heard.push([kind.tools[0].name,pcm.length>0]);return {state:"ok",picked:"open_patient_record",seconds:2};};
  assert.equal(await replayNight(env,night-3600000,rehearsal,lab),0);
  assert.equal(await replayNight(env,night,rehearsal,lab),2);
  assert.equal(await replayNight(env,night,rehearsal,lab),0);
  assert.deepEqual(heard.map(h=>h[0]).sort(),["mark_teeth","open_patient_record"]);
  assert.ok(heard.every(h=>h[1]));
  await mf.setOptions(one);
  s=await data("status");
  assert.deepEqual([s.report.simulated,s.report.ok,s.report.other],[2,1,1]);
  assert.deepEqual(s.report.confusions,[{expected:"mark_teeth",heard:"open_patient_record",count:1}]);
  // Retirar el permiso corta la grabación y el ensayo, incluso con un pase ya entregado.
  env={...env,DB:await mf.getD1Database("DB"),BUCKET:await mf.getR2Bucket("BUCKET")};
  const late=e();await recordOperations(env.DB,[late]);
  assert.equal(await code("disable"),200);assert.equal(await code("store",pack(late),grant),403);
  assert.equal(await replayNight(env,night+86400000,rehearsal,lab),0);
  assert.equal(await code("enable",{consent:true}),200);
  assert.equal(await code("store",pack(late),grant),403,"un pase anterior al nuevo permiso no sirve");
  assert.equal(await code("delete",at(bad)),200);
  s=await data("status");assert.equal(s.entries.length,1);assert.equal(s.runs.length,1);
  await env.BUCKET.put("fichas/intacta","x");
  await purgeLibrary(env.BUCKET,Date.now()+29*86400000);assert.equal((await data("status")).entries.length,1);
  await purgeLibrary(env.BUCKET,Date.now()+31*86400000);
  s=await data("status");assert.equal(s.entries.length+s.runs.length,0);assert.equal(s.on,true);assert.ok(await env.BUCKET.head("fichas/intacta"));
  console.log("Biblioteca de voz: permiso, cifrado, separación, ensayo, borrado y vencimiento correctos.");
}finally{await mf.dispose();}
