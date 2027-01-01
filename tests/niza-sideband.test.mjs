import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {activeSession,allowedSideband,supervise,reserveReturn} from "../app/niza-sideband-server.ts";
import {verifiedProof,sideStages,setPilot,pilotMode,pilotKey} from "../lib/niza-sideband.ts";
import {startSideband} from "../lib/niza-sideband-client.ts";
import {watching,setWatching,watchReport} from "../app/niza-sideband-watch-db.ts";
import {recordOperations} from "../app/niza-operations-db.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {completeReviewReceipt} from "../lib/live-review-receipt.ts";

const scope={owner:"one",space:"one",role:"titular",email:"dev@example.test",developers:"dev@example.test"};
const note="save_clinical_review",budget="save_budget_draft";
const receipt=completeReviewReceipt("review",15,true,0);
const proof=verifiedProof("call",note,7,JSON.stringify(receipt));
const budgetProof=verifiedProof("call2",budget,7,JSON.stringify({saved:true,verified:true,draftId:"draft",patientId:7,budgetId:16}));
function dbMock(){
  const sql=new DatabaseSync(":memory:");
  sql.exec(readFileSync("drizzle/0088_niza_sideband_returns.sql","utf8"));
  sql.exec(`CREATE TABLE live_session_guard(owner_id,session_id,state,lease_until,hard_until);
    CREATE TABLE evolutions(owner_id,patient_id,id,status);
    CREATE TABLE budgets(owner_id,patient_id,id);
    CREATE TABLE budget_drafts(space_id,user_id,patient_id,saved_budget_id,id,status);
    INSERT INTO live_session_guard VALUES('one','live_a','active',5000,5000);
    INSERT INTO evolutions VALUES('one',7,15,'vigente');
    INSERT INTO budgets VALUES('one',7,16);
    INSERT INTO budget_drafts VALUES('one','one',7,16,'draft','saved');`);
  return {sql,prepare(q){const stmt=sql.prepare(q);return {bind(...values){return {first:()=>stmt.get(...values),run:()=>({meta:stmt.run(...values)})};}};}};
}
test("solo origen propio y desarrollador en espacio personal con reserva vigente",async()=>{
  const request=(origin="https://local.test")=>new Request("https://local.test/api/live/sideband",{headers:{origin,upgrade:"websocket"}});
  assert.ok(allowedSideband(request(),scope));
  assert.ok(!allowedSideband(request("https://other.test"),scope));
  for(const bad of [{space:"two"},{role:"asistente"},{email:"x@example.test"}])assert.ok(!allowedSideband(request(),{...scope,...bad}));
  const db=dbMock();
  assert.ok(await activeSession(db,"one","live_a",1));
  assert.ok(!await activeSession(db,"two","live_a",1));
  assert.ok(!await activeSession(db,"one","live_a",5001));
});
test("D1 comprueba ficha, documento y borrador antes de reservar una única devolución",async()=>{
  const db=dbMock();
  const claim=p=>reserveReturn(db,"one","live_a",p,1);
  for(const wrong of [{...proof,patient:9},{...proof,record:9},{...budgetProof,source:"otro"}])assert.equal(await claim(wrong),false);
  assert.equal(await reserveReturn(db,"two","live_a",proof,1),false);
  assert.deepEqual((await Promise.all([claim(proof),claim(proof)])).sort(),[false,true]);
  assert.ok(await claim(budgetProof));
  db.sql.exec("UPDATE evolutions SET status='anulada'");
  assert.ok(!await claim({...proof,call:"other"}));
  assert.equal(db.sql.prepare("SELECT count(*) n FROM niza_sideband_returns").get().n,2);
});
test("negativas, lecturas parciales y destinos incompatibles no son comprobantes",()=>{
  for(const patch of [{blocked:true},{verified:false},{patientId:8},{partial:true},{uncertain:true},{pendingCount:1},{stage:"partial"},{verificationFailed:true}]){
    assert.equal(verifiedProof("call",note,7,JSON.stringify({...receipt,...patch})),undefined);
  }
  assert.equal(verifiedProof("call","mark_teeth",7,JSON.stringify(receipt)),undefined);
});
class Wire{
  handlers={};sent=[];closed=false;
  addEventListener(name,fn){this.handlers[name]=fn;}
  accept(){}
  send(s){this.sent.push(JSON.parse(s));}
  emit(msg){return this.handlers.message({data:JSON.stringify(msg)});}
  close(){this.closed=true;}
}
async function session(t,mode="recover",claim=async()=>true){
  const browser=new Wire(),live=new Wire();
  const stop=supervise(browser,{active:async id=>id==="live_a",attach:async()=>live,claim});
  t.after(stop);
  await browser.emit({id:"live_a",mode});
  const event=(event,event_id=crypto.randomUUID())=>live.emit({type:"response.event",event_id,delegation_id:"del",event});
  function call(p,args={patientId:7,reviewId:"review",draftId:"draft"}){
    event({type:"response.created",response:{id:"resp"}});
    const item={type:"function_call",call_id:p.call,name:p.kind,arguments:JSON.stringify(args)};
    event({type:"response.output_item.done",item},"evt");
    event({type:"response.output_item.done",item},"evt");
    event({type:"response.completed",response:{id:"resp",status:"completed",output:[]}});
  }
  return {live,browser,event,call};
}
test("modo observación descarta audio y texto, deduplica y jamás envía comandos",async t=>{
  const {live,browser,call}=await session(t,"observe");
  live.emit({type:"session.input_audio.append",audio:"privado"});
  live.emit({type:"session.input_transcript.delta",delta:"privado"});
  call(proof);
  assert.deepEqual(browser.sent.map(e=>e.type),["ready","partial","call"]);
  assert.doesNotMatch(JSON.stringify(browser.sent),/privado|patientId|review/);
  await browser.emit({proof});
  assert.deepEqual(live.sent,[]);
});
for(const p of [proof,budgetProof])test(p.kind+" · canal de datos caído, un comprobante y una continuación",async t=>{
  const {live,browser,call,event}=await session(t);
  call(p);
  await browser.emit({proof:p});
  assert.equal(browser.sent.at(-1).type,"checked");
  await browser.emit({commit:p.call});
  event({type:"response.created",response:{id:"next"}});
  assert.equal(browser.sent.at(-1).type,"response");
  await browser.emit({commit:p.call});
  assert.deepEqual(live.sent.map(x=>x.type),["response.item.create","response.create"]);
  assert.equal(live.sent[0].item.call_id,p.call);
  assert.doesNotMatch(JSON.stringify(live.sent),/patientId|reviewId|draftId|session.close/);
});
test("el comprobante puede adelantarse al segundo canal sin repetir la solicitud",async t=>{
  const {live,browser,call}=await session(t);
  const wait=browser.emit({proof});
  call(proof);
  await wait;
  assert.equal(browser.sent.at(-1).type,"checked");
  assert.deepEqual(live.sent,[]);
});
test("no se devuelve a otra propuesta ni a otra ficha y no se envía session.close",async t=>{
  const {live,browser,call}=await session(t);
  call(proof);
  for(const change of [{patient:9},{source:"otra"},{kind:budget}]){
    await browser.emit({proof:{...proof,...change}});
    assert.equal(browser.sent.at(-1).type,"uncertain");
  }
  browser.handlers.close();
  assert.ok(live.closed);
  assert.deepEqual(live.sent,[]);
});
test("voz nueva mientras se coteja en D1 invalida el retorno",async t=>{
  let finish;
  const {live,browser,call}=await session(t,"recover",()=>new Promise(resolve=>finish=resolve));
  call(proof);
  const wait=browser.emit({proof});
  live.emit({type:"session.input_transcript.delta",delta:"no"});
  finish(true);await wait;
  await browser.emit({commit:proof.call});
  assert.deepEqual(live.sent,[]);
});
test("el Centro acepta los códigos y enlaza el recorrido sin almacenar identificadores de Live",()=>{
  globalThis.__BUILD_TIME__="2026-12-26T12:00:00Z";
  const events=[],monitor=new ClinicalMonitor(e=>events.push(e),true);
  const flow=crypto.randomUUID();
  for(const stage of Object.keys(sideStages))monitor.sideObservation("hands",stage,flow);
  assert.equal(events.length,Object.keys(sideStages).length);
  assert.ok(events.every(e=>validOperation(e)&&e.flow===flow));
});
test("los recorridos históricos de los tres dispositivos sin comprobante nunca justifican un reenvío",()=>{
  const rows=JSON.parse(readFileSync("tests/fixtures/niza-dispatch-events.json","utf8"));
  assert.deepEqual([...new Set(rows.map(r=>r.platform))].sort(),["android","ios","pc"]);
  for(const row of rows){
    assert.equal(verifiedProof("call",row.tool,7,JSON.stringify(row)),undefined);
  }
});

test("P1 · ruido y un final tardío sin negativa conservan el retorno antes y después del cotejo",async t=>{
  const {live,browser,call}=await session(t);
  call(proof);
  live.emit({type:"input_audio_buffer.speech_started"});
  live.emit({type:"session.input_transcript.delta",delta:"sí"});
  await browser.emit({proof});
  assert.equal(browser.sent.at(-1).type,"checked");
  live.emit({type:"session.input_transcript.done",transcript:"Sí, guárdalo"});
  live.emit({type:"input_audio_buffer.speech_started"});
  await browser.emit({commit:proof.call});
  assert.deepEqual(live.sent.map(x=>x.type),["response.item.create","response.create"]);
});
test("P1 · una corrección o una negativa final retira la devolución ya cotejada",async t=>{
  for(const transcript of ["No, no guardes","Detente","Corrige la pieza","Cambia de paciente"]){
    const {live,browser,call}=await session(t);
    call(budgetProof);
    await browser.emit({proof:budgetProof});
    live.emit({type:"session.input_transcript.completed",transcript});
    await browser.emit({commit:budgetProof.call});
    assert.deepEqual(live.sent,[]);
  }
});
test("P2 · se resuelven los campos opcionales solo con el comprobante y el vínculo real en D1 local",async t=>{
  for(const args of [{draftId:"draft"},{patientId:7},{},{patientId:8},{draftId:"otro"},{patientId:null}]){
    const db=dbMock();
    const {live,browser,call}=await session(t,"recover",(id,p)=>reserveReturn(db,"one",id,p,1));
    call(budgetProof,args);
    await browser.emit({proof:budgetProof});
    await browser.emit({commit:budgetProof.call});
    assert.equal(live.sent.length,args.patientId===8||args.patientId===null||args.draftId==="otro"?0:2,JSON.stringify(args));
  }
});
test("P2 · ni un borrador ajeno ni una ficha contradictoria habilitan el retorno",async t=>{
  const db=dbMock();
  db.sql.exec("UPDATE budget_drafts SET user_id='two'");
  const {live,browser,call}=await session(t,"recover",(id,p)=>reserveReturn(db,"one",id,p,1));
  call(budgetProof,{});
  await browser.emit({proof:budgetProof});
  await browser.emit({commit:budgetProof.call});
  assert.deepEqual(live.sent,[]);
  const output=JSON.stringify({saved:true,verified:true,draftId:"draft",patientId:7,budgetId:16});
  assert.equal(verifiedProof("call2",budget,8,output),undefined);
  assert.deepEqual(verifiedProof("call2",budget,undefined,output),budgetProof);
});

function watchDb(){
  const sql=new DatabaseSync(":memory:");
  for(const file of ["0083_niza_operations","0089_niza_sideband_watch"])sql.exec(readFileSync("drizzle/"+file+".sql","utf8"));
  const prepare=q=>{const stmt=sql.prepare(q);return {bind:(...v)=>({first:()=>stmt.get(...v),all:()=>({results:stmt.all(...v)}),run:()=>({meta:stmt.run(...v)})})};};
  return {sql,prepare,batch:list=>list.map(s=>s.all())};
}
test("la observación activada en la cuenta no vence y solo la apaga quien la activó",async()=>{
  const db=watchDb(),year=365*86400000;
  assert.equal(await watching(db,"one"),false);
  assert.equal(await setWatching(db,"one",true,Date.now()-year),true);
  assert.equal(await setWatching(db,"one",true),true);
  assert.equal(await watching(db,"one"),true);
  assert.equal(await watching(db,"two"),false);
  await setWatching(db,"two",false);
  assert.equal(await watching(db,"one"),true);
  assert.equal(await setWatching(db,"one",false),false);
});
test("el Centro resume la última conexión y las señales reales",async()=>{
  const db=watchDb();
  assert.deepEqual(await watchReport(db),{last:null,connected:0,lost:0,missing:0,finals:0});
  const now=Date.now(),row=(stage,at,platform="pc")=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at,build:0,platform,browser:"edge",mode:"hands",
    tool:"audio_route_check",result:"read",signal:"none",requested:0,confirmed:0,checked:null,ms:0,points:[{stage,code:"ok",ms:0}]});
  await recordOperations(db,[row("side_connected",now-5000),row("side_connected",now-1000,"ios"),row("side_missing",now-500),row("side_call",now)]);
  assert.deepEqual(await watchReport(db),{last:{at:now-1000,platform:"ios"},connected:2,lost:0,missing:1,finals:0});
});
function browserLab(t){
  const store=new Map(),target=new EventTarget(),sockets=[],pilots=[];
  const before=["localStorage","window","location","WebSocket"].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  const set=(k,value)=>Object.defineProperty(globalThis,k,{value,configurable:true,writable:true});
  set("localStorage",{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)});
  set("window",target);set("location",{protocol:"https:",host:"local.test"});
  set("WebSocket",class{constructor(){this.readyState=1;this.sent=[];sockets.push(this);}send(m){this.sent.push(JSON.parse(m));}close(){this.readyState=3;}});
  t.after(()=>{for(const p of pilots)p.close();for(const [k,d] of before)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];});
  return {store,sockets,pilots};
}
test("con la cuenta activada observa sin elegir nada en el equipo; sin ella no se conecta",t=>{
  const {sockets,pilots}=browserLab(t);
  assert.equal(startSideband("live_a",()=>true,()=>{}),undefined);
  const pilot=startSideband("live_a",()=>true,()=>{},true,true);
  pilots.push(pilot);
  sockets[0].onopen();
  assert.deepEqual(sockets[0].sent,[{id:"live_a",mode:"observe",hands:true}]);
  assert.equal(pilot.recovering(),false);
  setPilot("off");
  assert.equal(sockets[0].readyState,3,"apagar corta la sesión en curso");
});
test("la recuperación vence a los 30 minutos y vuelve a la observación de la cuenta",t=>{
  const {store,sockets,pilots}=browserLab(t);
  setPilot("recover");
  assert.equal(pilotMode(),"recover");
  store.set(pilotKey,JSON.stringify({mode:"recover",until:Date.now()-1}));
  assert.equal(pilotMode(),"off");
  const pilot=startSideband("live_a",()=>true,()=>{},false,true);
  pilots.push(pilot);
  sockets[0].onopen();
  assert.equal(sockets[0].sent[0].mode,"observe");
});
test("lo normal se anota una vez por sesión y cada falla se conserva",t=>{
  const {sockets,pilots}=browserLab(t),seen=[];
  const pilot=startSideband("live_a",()=>true,stage=>seen.push(stage),false,true);
  pilots.push(pilot);
  const say=msg=>sockets[0].onmessage({data:JSON.stringify(msg)});
  say({type:"ready"});
  for(const call of ["a","b","c"]){say({type:"call",call});pilot.received(call,"flow");pilot.result(call,"mark_teeth",7,"{}",call!=="c",()=>true);}
  pilot.result("d","mark_teeth",7,"{}",false,()=>true);
  assert.deepEqual(seen,["side_connected","side_call","side_primary","side_unavailable","side_unavailable"]);
});
test("desconectar corta la sesión en curso aunque el navegador bloquee el almacenamiento",t=>{
  const {sockets,pilots}=browserLab(t);
  const denied=()=>{throw new Error("SecurityError");};
  localStorage.getItem=denied;localStorage.setItem=denied;
  pilots.push(startSideband("live_a",()=>true,()=>{},false,true));
  assert.equal(sockets[0].readyState,1);
  assert.throws(()=>setPilot("off"));
  assert.equal(sockets[0].readyState,3);
});

test("un solo attach para control y observación, sin entregar telemetría a un rol no autorizado",async t=>{
  for(const mode of ["operate","observe","recover"]){
    const browser=new Wire(),live=new Wire();
    let added=0,received=0,closed=0;
    const stop=supervise(browser,{active:async()=>true,diagnostic:mode!=="operate",
      attach:async()=>{added++;return live},claim:async()=>false,
      control:()=>({listen:async()=>{received++},close:()=>closed++})});
    t.after(stop);
    await browser.emit({mode,id:"live_a"});
    live.emit({type:"session.input_transcript.delta",delta:"privado"});
    assert.equal(added,1);
    assert.equal(received,1);
    assert.deepEqual(browser.sent.map(x=>x.type),mode==="operate"?["ready"]:["ready","partial"]);
    assert.doesNotMatch(JSON.stringify(browser.sent),/privado/);
    stop();assert.equal(closed,1);
  }
});
