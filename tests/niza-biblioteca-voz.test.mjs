import test from "node:test";
import assert from "node:assert/strict";
import {IncidentCapture} from "../lib/niza-audio-capture.ts";
import {packRecording,readRecording} from "../lib/niza-audio-incident.ts";
import {recoveryWave} from "../lib/niza-transcript-recovery.ts";
import {automaticGoal,goalChoices,libraryReport,libraryRetention,mainEvent,pickForNight,readRun,runMeta,score} from "../lib/niza-voice-library.ts";
import {liveLab,startLab} from "../lib/niza-live-lab.ts";
import {engineHomes} from "../lib/niza-engines.ts";

const frame=new Int16Array(3200).fill(400),wave=recoveryWave([frame],frame.length);
const bytes=async blob=>new Uint8Array(await blob.arrayBuffer());
const event=(o={})=>({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:Date.now()-1000,platform:"ios",browser:"safari",
  mode:"hands",tool:"open_patient_record",result:"selected",signal:"none",ms:10,requested:0,confirmed:0,checked:null,points:[],...o});
function harness(t,library=true){
  const sent=[],state={scope:"on"};
  const cap=new IncidentCapture(Date.now()+30000,()=>state.scope,()=>undefined,async(e,body,signal)=>{sent.push({e,body,signal});return true;},()=>{},library);
  t.after(()=>cap.stop());cap.model="gpt-live-1.2";
  const say=(id,text)=>{cap.frame(frame,true,true);cap.words(id,text,true);};
  return {sent,state,cap,say};
}
test("la biblioteca guarda también lo que salió bien, una grabación por turno",async t=>{
  const {cap,sent,say}=harness(t),at=Date.now();
  say(1,"abre la ficha de prueba");
  cap.observe(event({tool:"intent_review",result:"intent_met",at:at+5}),1);
  cap.observe(event({at:at+1}),1);cap.observe(event({tool:"get_dental_chart",result:"read",at:at+3}),1);
  assert.equal(sent.length,0);
  cap.finish();assert.equal(sent.length,1);
  assert.equal(sent[0].e.tool,"open_patient_record");assert.equal(sent[0].signal.aborted,false);
  const data=await bytes(sent[0].body);
  assert.equal(readRecording(data),null,"el depósito de atascos sigue rechazando éxitos");
  assert.equal(readRecording(data,Date.now(),true).info.live,"abre la ficha de prueba");
  assert.equal(readRecording(data,at+libraryRetention+10,true),null);
});
test("sin permiso de biblioteca un éxito no se guarda",t=>{
  const {cap,sent,say}=harness(t,false);
  say(1,"abre");cap.observe(event(),1);cap.finish();assert.equal(sent.length,0);
});
test("detener descarta lo pendiente y otra cuenta no hereda la voz",t=>{
  const a=harness(t);a.say(1,"uno");a.cap.observe(event(),1);a.cap.stop();a.cap.finish();assert.equal(a.sent.length,0);
  const b=harness(t);b.say(1,"uno");b.cap.observe(event(),1);b.state.scope="";b.cap.finish();assert.equal(b.sent.length,0);
});
test("una conversación larga entrega los turnos que salen de memoria",t=>{
  const {cap,sent,say}=harness(t);
  for(let i=1;i<=6;i++){say(i,"orden "+i);cap.observe(event(),i);cap.frame(new Int16Array(11200),false,true);}
  cap.finish();assert.equal(sent.length,6);
});
test("el chat escrito y las comprobaciones de audio nunca se graban",()=>{
  assert.equal(mainEvent([event({mode:"text"}),event({tool:"audio_route_check"}),event({result:"running"})]),undefined);
  assert.equal(mainEvent([event({tool:"intent_review",result:"intent_unclear"})]),undefined,"conversación de fondo");
  const bad=event({tool:"mark_teeth",result:"blocked"});
  assert.equal(mainEvent([event(),bad]),bad);
});
test("solo una orden terminada bien sirve de ejemplo automático",()=>{
  assert.equal(automaticGoal("open_patient_record","selected",false),"open_patient_record");
  for(const args of [["open_patient_record","selected",true],["open_patient_record","blocked",false],["select_engine","executed",false],["inventada","read",false]])
    assert.equal(automaticGoal(...args),undefined);
  assert.ok(goalChoices().every(([name])=>engineHomes(name).length));
  assert.ok(goalChoices().some(([name])=>name==="save_clinical_review"));
});
test("puntaje, regresión y prioridad nocturna",()=>{
  assert.equal(score("mark_teeth","mark_teeth"),"ok");assert.equal(score("mark_teeth","find_patient"),"step");
  assert.equal(score("mark_teeth","create_reminder"),"other");assert.equal(score("mark_teeth"),"none");
  const at=Date.now(); // La prioridad empatada conserva el orden, incluso en una máquina lenta.
  const run=(o={})=>({id:crypto.randomUUID(),at,expected:"mark_teeth",manual:false,build:1,ranAt:1,...o});
  const runs=[run({outcome:"ok",previous:"other"}),run({outcome:"other",heard:"create_reminder",previous:"ok"}),run({ranAt:0,build:0}),run({outcome:"error"})];
  const r=libraryReport(runs);
  assert.deepEqual([r.examples,r.simulated,r.ok,r.other,r.regressions,r.recovered],[4,2,1,1,1,1]);
  assert.deepEqual(r.confusions,[{expected:"mark_teeth",heard:"create_reminder",count:1}]);
  assert.deepEqual(pickForNight(runs,2,2).map(x=>x.outcome),["other","error"]);
  assert.deepEqual(pickForNight([...runs.slice(0,3),{...runs[3],at:at+1}],2,2).map(x=>x.outcome),["error","other"]);
  assert.deepEqual(pickForNight(runs,1,9).map(x=>x.outcome),["error",undefined]);
  for(const x of runs)assert.deepEqual(readRun(x.at+"-"+x.id,runMeta(x)),{heard:undefined,outcome:undefined,previous:undefined,...x});
});
test("el ensayo usa las funciones reales, anota la primera y no devuelve ningún resultado",async()=>{
  const kind={tools:[{name:"mark_teeth"},{name:"find_patient"}],instructions:"guía real",intelligence:{model:"m",reasoning:{effort:"low"}}};
  const start=startLab(kind).session.delegation.responses;
  assert.deepEqual([start.instructions,start.tools.length,start.reasoning.effort],["guía real",2,"low"]);
  const sent=[],on={};
  const emit=m=>on.message({data:JSON.stringify(m)});
  const socket={accept(){},close(){},addEventListener(n,f){on[n]=f;},send(raw){
    const m=JSON.parse(raw);sent.push(m.type);
    if(m.type==="session.start")queueMicrotask(()=>emit({type:"session.started",session:{model:"gpt-live-1.2"}}));
    if(m.type==="session.input_audio.append"&&sent.filter(x=>x===m.type).length===2)queueMicrotask(()=>{
      emit({type:"response.event",event:{type:"response.output_item.done",item:{type:"function_call",name:"mark_teeth",arguments:"{}"}}});
      emit({type:"response.event",event:{type:"response.output_item.done",item:{type:"function_call",name:"find_patient",arguments:"{}"}}});});
    if(m.type==="session.close")queueMicrotask(()=>emit({type:"session.closed",session:{model:"gpt-live-1.2"},usage:{seconds:3}}));
  }};
  const result=await liveLab("k","o",new Uint8Array(9600),kind,null,{platform:"pc",browser:"other"},async()=>({status:101,webSocket:socket}));
  assert.deepEqual(result,{state:"ok",picked:"mark_teeth",seconds:3,closed:true});
  assert.deepEqual([...new Set(sent)],["session.start","session.input_audio.append","session.close"]);
});

test("la biblioteca conserva el inicio suave y une solo un intervalo aislado respaldado por Live",async t=>{
 for(const mode of ["completo","otro","mezcla","sinTiempo"]){
   const {cap,sent}=harness(t);
   cap.frame(new Int16Array(800).fill(9),false,true);
   cap.frame(frame,true,true);cap.frame(new Int16Array(11200),false,true);
   if(mode==="otro")cap.words(1,"anterior",true);
   if(mode==="mezcla")cap.frame(frame,true,false);
   cap.frame(new Int16Array(3200).fill(600),true,true);
   cap.words(2,"segunda parte",true,false,mode==="sinTiempo"?0:1150);
   cap.observe(event(),2);cap.finish();
   const data=readRecording(await bytes(sent[0].body),Date.now(),true);
   const samples=new Int16Array(await data.clips.order.arrayBuffer(),44);
   assert.equal(samples.includes(400),mode==="completo",mode);
   assert.equal(samples.includes(9),mode==="completo",mode);
   assert.equal(samples.at(-1),600);
 }
});

test("secuencia técnica del 30 de diciembre, acciones antes y después del texto sin cruzar turnos",async t=>{
  // Orden observado en el recorrido de las 09:22. Límites del turno y palabras de control simulados.
  const {cap,sent}=harness(t),flow=crypto.randomUUID(),at=Date.now();
  const calls=[["list_agenda_blocks","failed"],["list_agenda_blocks","read"],["get_screen_state","read"],
    ["open_agenda_date","empty"],["look_at_screen","executed"],["press_button","blocked"],
    ["select_engine","executed"],["remove_agenda_block","verified"]].map(([tool,result],i)=>event({flow,at:at+i,tool,result}));
  cap.frame(frame,true,true);
  cap.observe(calls[0],1);cap.observe(event({tool:"create_agenda_block",result:"verified"}),2);
  cap.words(1,"orden parcial",false);
  for(const call of calls.slice(1))cap.observe(call,1);
  cap.words(1,"orden de control completa",true);
  cap.finish();
  assert.equal(sent.length,1);
  const {info}=readRecording(await bytes(sent[0].body),Date.now(),true);
  assert.equal(info.live,"orden de control completa");
  assert.deepEqual([info.event,...info.links].map(e=>[e.id,e.result]),calls.map(e=>[e.id,e.result]));
  assert.equal(info.final,true);
});
test("los eventos adelantados se descartan al cambiar de paciente",t=>{
  const {cap,sent,say}=harness(t);
  cap.target(1,23);cap.observe(event(),1);cap.target(1,24);say(1,"prueba");cap.finish();
  assert.equal(sent.length,0);
});
test("sin audio informa la pérdida y no toma otro turno",t=>{
  let lost=0;
  const cap=new IncidentCapture(Date.now()+30000,()=>"A",()=>undefined,async()=>assert.fail(),()=>{},true,()=>lost++);
  t.after(()=>cap.stop());
  cap.frame(frame,false,false);cap.words(1,"prueba",true);cap.observe(event(),1);
  cap.frame(frame,true,true);cap.words(2,"otra orden",true);cap.finish();
  assert.equal(lost,1);
});
test("al colgar no se envía el audio hasta recibir el último acuse del turno",async t=>{
  const {ReportQueue,recordingReceipts,operationReceipt}=await import("../lib/niza-operation-client.ts");
  const first=event(),last=event({tool:"get_dental_chart",result:"read"});
  let release;
  const late=new Promise(resolve=>{release=resolve;});
  const queue=new ReportQueue(async batch=>{
    if(batch.includes(last))await late;
    return batch.map(({id,result})=>({id,result}));
  });
  t.after(()=>queue.stop());
  queue.push(first);assert.equal(await operationReceipt(first),true);
  queue.push(last);
  let uploaded=false,done;
  const capture=new IncidentCapture(Date.now()+30000,()=>"on",()=>undefined,(e,body,signal,linked)=>{
    assert.equal(e,first);assert.deepEqual(linked,[last]);
    return done=recordingReceipts(e,linked).then(ok=>{uploaded=ok;return ok;});
  },()=>{},true);
  capture.frame(frame,true,true);capture.words(1,"prueba",true);
  capture.observe(first,1);capture.observe(last,1);capture.finish();
  await new Promise(resolve=>setImmediate(resolve));assert.equal(uploaded,false);
  release();assert.equal(await done,true);assert.equal(uploaded,true);
  assert.equal(await recordingReceipts(first,[{...last}]),false);
});

test("a450ac12: conservar audio independiente en espera, rechazo y verificación",async t=>{
  // Solo tiempos relativos y estados técnicos reales. Señal de laboratorio, sin atribuir palabras.
  const {cap,sent}=harness(t),flow=crypto.randomUUID(),start=Date.now()-20000;
  const trace=[[0,"waiting",3889],[8699,"blocked",2558],[14714,"verified",8902]];
  for(const [i,[offset,result,ms]] of trace.entries()){
    const e=event({flow,at:start+offset,tool:"remove_agenda_block",result,ms,
      signal:i===1?"review_turn_same":"none"});
    cap.frame(new Int16Array(3200).fill(400+i),true,true);
    cap.words(i,"",i===2);
    cap.observe(e,i);
    cap.frame(frame,false,false);
  }
  cap.finish();
  assert.equal(sent.length,3);
  for(const [i,{body}] of sent.entries()){
    const r=readRecording(await bytes(body),Date.now(),true);
    assert.equal(r.info.event.result,trace[i][1]);
    assert.equal(r.info.event.flow,flow);
    assert.equal(new DataView(await r.clips.order.arrayBuffer()).getInt16(44,true),400+i);
  }
});

test("30-dic 15:04: hablar encima de Niza ya no pierde la grabación",async t=>{
  // Primera frase limpia; las órdenes siguientes se dicen mientras Niza contesta por el altavoz.
  const {cap,sent}=harness(t),part=n=>new Int16Array(3200).fill(n),quiet=new Int16Array(3200);
  cap.frame(part(400),true,true);cap.words(1,"hola",true);
  for(const turn of [2,3]){
    for(let i=0;i<4;i++)cap.frame(part(500+turn),true,false);
    cap.words(turn,"bloquea el viernes",false);
    cap.frame(quiet,false,false);
    cap.observe(event({tool:"create_agenda_block",result:"blocked",signal:"human_stop"}),turn);
  }
  cap.finish();
  assert.equal(sent.length,2);
  for(const [i,{body}] of sent.entries()){
    const data=readRecording(await bytes(body),Date.now(),true),pcm=new Int16Array(await data.clips.order.arrayBuffer(),44);
    assert.equal(data.info.mixed,true);assert.equal(readRecording(await bytes(body)),null);
    assert.deepEqual([...new Set(pcm)],[502+i,0],"cada turno conserva solo su voz");
  }
  assert.equal(automaticGoal("open_patient_record","selected",false,true),undefined,"no entra solo al simulador");
});
test("si Niza contesta antes de que termine la frase, el final no se corta",async t=>{
  const {cap,sent}=harness(t),part=n=>new Int16Array(3200).fill(n);
  cap.frame(part(400),true,true);cap.words(1,"bloquea",false);
  cap.frame(part(401),true,false);cap.words(1,"bloquea el viernes",true);
  cap.observe(event(),1);cap.finish();
  const data=readRecording(await bytes(sent[0].body),Date.now(),true);
  assert.deepEqual([...new Set(new Int16Array(await data.clips.order.arrayBuffer(),44))],[400,401]);
});
test("los atascos de una sola sesión siguen sin voz mezclada",t=>{
  const {cap,sent}=harness(t,false);
  cap.frame(frame,true,false);cap.words(1,"prueba",true);cap.observe(event({tool:"mark_teeth",result:"blocked"}),1);cap.finish();
  assert.equal(sent.length,0);
});
test("un tramo ya unido a su turno no se entrega a la frase siguiente",async t=>{
  const {cap,sent}=harness(t),part=n=>new Int16Array(3200).fill(n),quiet=()=>cap.frame(new Int16Array(11200),false,true);
  cap.frame(part(400),true,true);cap.words(1,"bloquea",false);quiet();
  cap.frame(part(401),true,false);cap.words(1,"bloquea el viernes",false);cap.observe(event(),1);
  cap.frame(new Int16Array(3200),false,false);
  cap.frame(part(402),true,false);cap.words(2,"y el lunes",true);cap.observe(event(),2);cap.finish();
  const clips=await Promise.all(sent.map(async s=>readRecording(await bytes(s.body),Date.now(),true)));
  const heard=await Promise.all(clips.map(async c=>new Set(new Int16Array(await c.clips.order.arrayBuffer(),44))));
  assert.ok(heard[0].has(400)&&heard[0].has(401)&&!heard[0].has(402));
  assert.deepEqual([...heard[1]],[402]);assert.equal(clips[1].info.mixed,true);
});
