// Autenticación simulada, ruta real con D1, R2 y Web Crypto locales. No usa claves reales.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {packRecording,readRecording,audioRetention} from "../lib/niza-audio-incident.ts";
import {recordOperations} from "../app/niza-operations-db.ts";
import {purgeVoiceIncidents} from "../lib/niza-audio-vault.ts";
const require=createRequire(import.meta.url);
const {Miniflare}=require("miniflare"),{build}=require("esbuild");
const {outputFiles:[worker]}=await build({stdin:{contents:`
 import {POST} from "./app/api/live/voice-incidents/route";
 export default {fetch:request=>POST(request)};
`,loader:"ts",resolveDir:process.cwd()},bundle:true,format:"esm",write:false,external:["cloudflare:workers"],plugins:[{
  name:"simulated-identity",setup(b){
    b.onResolve({filter:/app\/chatgpt-auth$/},()=>({path:"auth",namespace:"fixture"}));
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:`
     import {env} from "cloudflare:workers";
     export const getChatGPTUser=()=>({userId:"owner",email:env.PERSON==="two"?"primary@example.invalid":"second@example.invalid",personalId:env.PERSON,role:env.ROLE});
     export const personalIdOf=user=>user.personalId,spaceRoleOf=user=>user.role;
    `}));
  }
}]});
const config={modules:true,script:worker.text,compatibilityDate:"2026-05-22",d1Databases:{DB:"fixture-report"},r2Buckets:{BUCKET:"fixture-vault"}};
const secret=crypto.randomUUID();
const as=(PERSON,ROLE="dentista")=>({...config,bindings:{NIZA_INCIDENT_SECRET:secret,DEVELOPER_EMAILS:"primary@example.invalid,second@example.invalid",CLINIC_OWNERS:JSON.stringify({"second@example.invalid":"second-owner"}),PERSON,ROLE}});
const mf=new Miniflare(as("second-owner"));
try{
 const db=await mf.getD1Database("DB"),bucket=await mf.getR2Bucket("BUCKET");
 for(const stmt of readFileSync("drizzle/0083_niza_operations.sql","utf8").split("--> statement-breakpoint"))
   await db.exec(stmt.replace(/\n/g," ").trim());
 const post=(action,body={},token="",origin="https://fixture.test")=>mf.dispatchFetch("https://fixture.test/?action="+action,
   {method:"POST",body:body instanceof Blob?body:JSON.stringify(body),headers:{origin,"x-niza-grant":token}});
 const {scope,entries}=await (await post("list")).json();
 assert.ok(scope);assert.deepEqual(entries,[]);
 assert.equal((await post("list",{},"","https://other.test")).status,403);
 assert.equal((await post("arm",{scope})).status,400);
 const {grant}=await (await post("arm",{scope,consent:true})).json();assert.ok(grant);
 const e={id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"android",browser:"chrome",mode:"hands",
   tool:"save_clinical_review",result:"blocked",signal:"context",ms:1200,requested:0,confirmed:0,checked:null,points:[{stage:"confirmation_incomplete",code:"blocked",ms:30}]};
 const info={model:"gpt-live-1.2",event:e,live:"Texto privado de prueba",reference:"",origin:"",question:"",offer:"",final:false};
 const clip=recoveryWave([new Int16Array(3200).fill(300)],3200);
 const body=packRecording(info,{order:clip});
 assert.equal((await post("store",body)).status,403);
 assert.equal((await post("store",body,grant)).status,409);
 assert.equal((await recordOperations(db,[e])).length,1);
 assert.equal((await post("store",body,grant)).status,200);
 assert.equal((await post("store",body,grant)).status,409);
 const entry={scope,id:e.id,at:e.at};
 const listed=await (await post("list")).json();
 assert.equal(listed.entries.length,1);assert.ok(!JSON.stringify(listed).includes("Texto privado"));
 const obj={key:(await bucket.list()).objects[0].key};
 assert.ok(!Buffer.from(await (await bucket.get(obj.key)).arrayBuffer()).includes("Texto privado"));
 const audio=await post("open",entry);
 assert.equal(audio.status,200);assert.match(audio.headers.get("cache-control"),/no-store/);
 assert.deepEqual(readRecording(new Uint8Array(await audio.arrayBuffer())).info.event,e);
 assert.equal((await post("list&developer=1")).status,403);
 await mf.setOptions(as("two"));
 assert.equal((await (await post("list&developer=2")).json()).entries.length,1);
 assert.equal((await post("open&developer=2",entry)).status,200);
 assert.equal((await post("delete&developer=2",entry)).status,403);
 const second=await (await post("list")).json();
 assert.deepEqual(second.entries,[]);
 assert.equal((await post("open",entry)).status,403);
 assert.equal((await post("open",{...entry,scope:second.scope})).status,404);
 assert.equal((await post("store",body,grant)).status,403);
 assert.equal((await post("delete",entry)).status,403);
 await mf.setOptions(as("one","recepcion"));
 assert.equal((await post("list")).status,403);
 await mf.setOptions(as("second-owner"));
 assert.equal((await post("delete",entry)).status,200);
 assert.equal((await post("open",entry)).status,404);
 const bucket2=await mf.getR2Bucket("BUCKET");
 await bucket2.put(obj.key,"expired");await bucket2.put("images/untouched","keep");
 await purgeVoiceIncidents(bucket2,Date.now()+audioRetention+1);
 assert.deepEqual((await bucket2.list()).objects.map(o=>o.key),["images/untouched"]);
 console.log("OK · permiso, acuse D1, cifrado R2, duplicados, acceso, lectura, eliminación y caducidad");
}finally{await mf.dispose();}
