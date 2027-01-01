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
test("sin audio aislado informa la pérdida y no toma otro turno",t=>{
  let lost=0;
  const cap=new IncidentCapture(Date.now()+30000,()=>"A",()=>undefined,async()=>assert.fail(),()=>{},true,()=>lost++);
  t.after(()=>cap.stop());
  cap.frame(frame,true,false);cap.words(1,"prueba",true);cap.observe(event(),1);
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

test("15:53 · bloqueo en iPhone, fragmento y respaldo tardío quedan juntos sin autoridad",async t=>{
  // Intervalos reales relativos al inicio de la vista previa. PCM y palabras de control.
  const {reviewOnly}=await import("../lib/niza-audio-incident.ts");
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const {cap,sent}=harness(t),at=Date.now(),flow=crypto.randomUUID();
  cap.frame(new Int16Array(1024).fill(640),true,true);
  cap.words(3,"bloquea",false);
  t.mock.timers.tick(3809);
  cap.observe(event({flow,at,ms:3809,tool:"preview_agenda_block",result:"ready"}),3);
  t.mock.timers.tick(10401-3809);
  cap.incompatible(3,"otra frase de control");
  cap.words(3,"bloquea el domingo",true);
  t.mock.timers.tick(4000);
  assert.equal(sent.length,1);
  const raw=await bytes(sent[0].body);
  const {info,clips}=readRecording(raw,Date.now(),true);
  assert.equal(info.event.flow,flow);
  assert.equal(info.capture.turn,3);
  assert.equal(info.capture.partial,"bloquea");
  assert.equal(info.live,"bloquea el domingo");
  assert.equal(info.capture.incompatible,"otra frase de control");
  assert.equal(info.reference,"");
  assert.equal(reviewOnly(info),true);
  assert.equal(clips.order.size,44+2048);
  assert.equal(readRecording(raw),null);
  for(const extra of [{voiced:0},{voiced:1920},{cut:"otro"},{extra:true}]){
    const bad=packRecording({...info,capture:{...info.capture,...extra}},clips);
    assert.equal(readRecording(await bytes(bad),Date.now(),true),null);
  }
});
test("el límite depende de la voz, sin rellenar ni confundir el inicio suave con voz",async t=>{
  const {reviewOnly}=await import("../lib/niza-audio-incident.ts");
  for(const n of [1,1024,1919,1920,3200]){
    const {cap,sent}=harness(t);
    cap.frame(new Int16Array(3500).fill(1),false,true);
    cap.frame(new Int16Array(1300).fill(2),false,true);
    cap.frame(new Int16Array(n).fill(400),true,true);
    cap.words(1,"prueba",true);cap.observe(event(),1);cap.finish();
    const {info,clips}=readRecording(await bytes(sent[0].body),Date.now(),true);
    assert.equal(reviewOnly(info),n<1920);
    const pcm=new Int16Array(await clips.order.arrayBuffer(),44);
    assert.equal(pcm.length,3840+n);
    assert.deepEqual([pcm[2539],pcm[2540],pcm[3839],pcm[3840]],[1,2,2,400]);
  }
});
test("el solapamiento y la desconexión no aportan muestras al siguiente turno",async t=>{
  const {reviewOnly}=await import("../lib/niza-audio-incident.ts");
  for(const cut of ["overlap","interrupted"]){
    const {cap,sent,say}=harness(t);
    cap.frame(new Int16Array(3200).fill(900),true,true);
    cap.words(1,"parte",false);cap.observe(event(),1);
    if(cut==="overlap")cap.frame(new Int16Array(800).fill(700),true,false);
    else cap.disconnect();
    say(2,"segunda");cap.observe(event(),2);cap.finish();
    const [a,b]=await Promise.all(sent.map(async x=>readRecording(await bytes(x.body),Date.now(),true)));
    assert.equal(a.info.capture.cut,cut);
    assert.ok(reviewOnly(a.info));assert.ok(!reviewOnly(b.info));
    assert.ok(new Int16Array(await a.clips.order.arrayBuffer(),44).every(x=>x===900));
    assert.ok(new Int16Array(await b.clips.order.arrayBuffer(),44).every(x=>x===400));
  }
});
test("cada pérdida y cada entrega lleva su recorrido aunque coincidan los códigos",async t=>{
  const {ClinicalMonitor}=await import("../lib/niza-operation-client.ts");
  const {validOperation}=await import("../lib/niza-operations.ts");
  const reports=[],m=new ClinicalMonitor(e=>reports.push(e));
  const cap=new IncidentCapture(Date.now()+30000,()=>"on",()=>undefined,async()=>assert.fail(),()=>{},true,
    (stage,e)=>m.audioObservation(e.mode,stage,"uncertain",undefined,{},e));
  t.after(()=>cap.stop());
  const calls=[event(),event(),event()];
  cap.frame(frame,true,false);
  for(let i=0;i<2;i++){cap.words(i,"texto privado",false);cap.observe(calls[i],i);}
  cap.observe(calls[2],2);
  cap.finish();
  for(const e of calls)m.audioObservation(e.mode,"audio_library_saved","ok",undefined,{},e);
  assert.deepEqual(reports.map(x=>x.flow),[...calls,...calls].map(x=>x.flow));
  assert.deepEqual(reports.slice(0,3).map(x=>x.points[0].stage),["audio_library_mixed","audio_library_mixed","audio_library_no_words"]);
  assert.ok(reports.every(x=>validOperation(x)));
  const {bindings}=await import("../app/niza-operations-db.ts");
  assert.deepEqual(reports.map(x=>JSON.parse(bindings(x).at(-1))[0].recordingFor),[...calls,...calls].map(e=>e.id));
  assert.ok(!validOperation({...reports[0],points:[{...reports[0].points[0],recordingFor:"texto privado"}]}));
  assert.ok(!JSON.stringify(reports).includes("privado"));
});

test("una muestra de revisión no se programa ni llega al modelo aunque se fuerce el ensayo",async t=>{
  const {syncExamples,replay}=await import("../app/niza-replay.ts");
  const {cap,sent}=harness(t);
  const op=event({tool:"create_agenda_block",result:"verified"});
  cap.frame(frame,true,true);cap.words(1,"bloquea",false);
  cap.incompatible(1,"otra instrucción");cap.observe(op,1);cap.finish();
  const raw=await bytes(sent[0].body),entry={id:op.id,at:op.at,meta:{tool:op.tool,result:op.result,review:"1"}};
  const vault={list:async()=>({entries:[entry]}),open:async()=>raw};
  const bucket={list:async()=>({objects:[]}),put:async()=>assert.fail("no debe programarse")};
  const {runs}=await syncExamples(bucket,"test",vault);
  assert.deepEqual(runs,[]);
  const result=await replay({},"test",vault,{},entry,()=>assert.fail(),()=>assert.fail());
  assert.equal(result.outcome,"error");
});

test("PC fe95704d · 6 y 3 evaluaciones tardías enlazan dos grabaciones, sin repetir audio",async t=>{
  // Desfases del diagnóstico de las 19:13:30 y 19:14:01. PCM y palabras de laboratorio.
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const sent=[],loss=[],links=[];
  const cap=new IncidentCapture(Date.now()+200000,()=>"on",()=>undefined,async e=>{sent.push(e.id);return true;},
    ()=>{},true,(reason,e)=>loss.push([reason,e.id]),(e,id)=>links.push([e.id,id]));
  t.after(()=>cap.stop());
  const first=event({tool:"scroll_screen",result:"executed",ms:1472});
  cap.frame(frame,true,true);cap.words(1,"baja",false);cap.observe(first,1);
  cap.frame(new Int16Array(11200),false,true);
  t.mock.timers.tick(30723);
  const second=event({tool:"scroll_screen",result:"executed",ms:607});
  cap.frame(frame,true,true);cap.words(2,"baja",false);cap.observe(second,2);
  for(let turn=3;turn<=95;turn++){
    cap.frame(frame,true,true);cap.words(turn,"otra",true);
  }
  t.mock.timers.tick(80766);
  const expected=[];
  for(const [turn,n,id] of [[1,6,first.id],[2,3,second.id]]){
    for(let i=0;i<n;i++){
      const e=event({tool:"intent_review",result:i?"omitted":"intent_met"});
      cap.observe(e,turn);expected.push([e.id,id]);
    }
  }
  for(let i=3;i<=95;i++)cap.observe(event({tool:"intent_review",result:"intent_unclear"}),i);
  cap.finish();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(loss,[]);assert.deepEqual(sent,[first.id,second.id]);assert.deepEqual(links,expected);
});

test("PC · dos desplazamientos y un cierre con pausas de menos de 700 ms tienen muestras disjuntas",async t=>{
  const {cap,sent}=harness(t);
  for(const [i,ms] of [454,469,155].entries()){
    if(i)cap.frame(new Int16Array(3200),false,true);
    cap.frame(new Int16Array(3200).fill(501+i),true,true);
    cap.words(i+1,i===2?"cierra":"baja",false,false,200,true);
    cap.observe(event({tool:i===2?"close_window":"scroll_screen",result:"executed",ms}),i+1);
  }
  cap.finish();assert.equal(sent.length,3);
  for(const [i,item] of sent.entries()){
    const {info,clips}=readRecording(await bytes(item.body),Date.now(),true);
    assert.equal(info.capture.turn,i+1);assert.equal(info.capture.voiced,3200);
    const pcm=new Int16Array(await clips.order.arrayBuffer(),44);
    assert.equal(pcm.filter(Boolean).length,3200);
    assert.ok(pcm.every(n=>!n||n===501+i));
  }
});

test("un turno con operación adelantada resiste una ráfaga de parciales y entrega solo su PCM",async t=>{
  const {cap,sent}=harness(t);
  const call=event({tool:"close_window",result:"executed"});
  cap.observe(call,1);
  for(let i=2;i<=40;i++)cap.observe(i%2?event({tool:"intent_review",result:"intent_unclear"}):event({tool:"scroll_screen",result:"executed"}),i);
  cap.frame(frame,true,true);cap.words(1,"cierra",true);cap.finish();
  assert.deepEqual(sent.map(x=>x.e.id),[call.id]);
});

test("las evaluaciones se vinculan solo con acuse confirmado y sin revocación",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  for(const mode of ["saved","failed","stop","target"]){
    let resolve;
    const ack=new Promise(done=>{resolve=done;});
    const links=[],loss=[];
    const cap=new IncidentCapture(Date.now()+30000,()=>"on",()=>undefined,()=>ack,()=>{},true,
      reason=>loss.push(reason),(e,id)=>links.push(id));
    const original=event();
    cap.target(1,1);cap.frame(frame,true,true);cap.words(1,"abre",true);cap.observe(original,1);
    t.mock.timers.tick(8100);
    cap.observe(event({tool:"intent_review",result:"omitted"}),1);
    assert.deepEqual(links,[]);
    if(mode==="stop")cap.stop();
    if(mode==="target")cap.target(1,2);
    resolve(mode!=="failed");await new Promise(r=>setImmediate(r));
    assert.deepEqual(links,mode==="saved"?[original.id]:[]);
    assert.deepEqual(loss,mode==="failed"?["audio_library_upload"]:[]);
    cap.stop();
  }
});
test("sin evidencia de frontera no se presta audio, tampoco a una recuperación ni tras solaparse",async t=>{
  for(const mode of ["sinVozNueva","mismoTurno","mezcla","recuperado"]){
    const {cap,sent}=harness(t);
    cap.frame(frame,true,true);cap.words(1,"primera",false,false,200,true);
    cap.frame(new Int16Array(3200),false,true);
    if(mode!=="sinVozNueva")cap.frame(new Int16Array(3200).fill(700),true,mode!=="mezcla");
    cap.words(2,"segunda",false,mode==="recuperado",200,mode!=="mismoTurno");
    cap.observe(event(),2);cap.finish();assert.equal(sent.length,0,mode);
  }
});
test("si las palabras preceden a las muestras, el siguiente parcial del mismo turno recoge solo la voz nueva",async t=>{
  const {cap,sent}=harness(t);
  cap.frame(frame,true,true);cap.words(1,"primera",false);
  cap.frame(new Int16Array(3200),false,true);
  cap.words(2,"baja",false,false,0,true);cap.observe(event(),2);
  cap.frame(new Int16Array(3200).fill(700),true,true);
  cap.words(2,"baja otra vez",true);cap.finish();
  const record=readRecording(await bytes(sent[0].body),Date.now(),true);
  assert.equal(record.info.capture.turn,2);
  assert.ok(new Int16Array(await record.clips.order.arrayBuffer(),44).every(x=>x===700));
});
test("el vínculo del Centro lleva dos referencias opacas y no admite texto libre",async()=>{
  const {ClinicalMonitor}=await import("../lib/niza-operation-client.ts");
  const {validOperation}=await import("../lib/niza-operations.ts"),{bindings}=await import("../app/niza-operations-db.ts");
  const log=[],m=new ClinicalMonitor(x=>log.push(x)),e=event({tool:"intent_review",result:"omitted"}),id=crypto.randomUUID();
  m.audioObservation("hands","audio_library_linked","ok",undefined,{},e,id);
  const report=log[0],point=JSON.parse(bindings(report).at(-1))[0];
  assert.ok(validOperation(report));assert.equal(point.recordingFor,e.id);assert.equal(point.recordingId,id);
  for(const recordingId of [e.id,"texto libre",undefined])assert.ok(!validOperation({...report,points:[{...point,recordingId}]}));
});

test("iPhone 3f407aa9 y 7d625a38 · cinco acciones en tres clips y el parcial posterior por separado",async t=>{
  // Orden, tiempos de operación y vínculos del diagnóstico. El texto y la onda son controles.
  const {cap,sent}=harness(t),flow=crypto.randomUUID();
  const calls=[["select_engine","executed",3651],["list_agenda_blocks","empty",2669],
    ["preview_agenda_block","ready",4812],["create_agenda_block","verified",6156],
    ["set_agenda_block_reason","verified",5218],["intent_review","omitted",8711]]
    .map(([tool,result,ms],i)=>event({tool,result,ms,flow:i===5?crypto.randomUUID():flow}));
  const groups=[[0,1],[2,3],[4],[5]];
  for(const [i,indices] of groups.entries()){
    cap.frame(new Int16Array(3200).fill(601+i),true,true);
    cap.words(i+1,"control "+i,false,false,200,true);
    if(i<2)cap.incompatible(i+1,"otro texto");
    if(i===2)cap.words(i+1,"motivo de control",true,true);
    for(const n of indices)cap.observe(calls[n],i+1);
    cap.frame(new Int16Array(11200),false,true);
  }
  cap.finish();
  assert.equal(sent.length,4);
  for(const [i,{body}] of sent.entries()){
    const {info,clips}=readRecording(await bytes(body),Date.now(),true);
    assert.deepEqual([info.event,...info.links??[]].map(e=>e.id).sort(),groups[i].map(n=>calls[n].id).sort());
    assert.equal(info.capture.turn,i+1);
    assert.equal(Boolean(info.capture.incompatible),i<2);
    assert.ok(new Int16Array(await clips.order.arrayBuffer(),44).every(n=>!n||n===601+i));
  }
});

test("al vencer los acuses no se reutiliza una grabación para otra intervención",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.now()});
  const links=[],sent=[];
  const cap=new IncidentCapture(Date.now()+300000,()=>"on",()=>undefined,async e=>{sent.push(e.id);return true;},
    ()=>{},true,()=>{},(_,id)=>links.push(id));
  const e=event();
  cap.frame(frame,true,true);cap.words(1,"primera",true);cap.observe(e,1);
  t.mock.timers.tick(11000);t.mock.timers.tick(201000);
  cap.frame(frame,true,true);cap.words(2,"segunda",true);
  cap.observe(event({tool:"intent_review",result:"omitted"}),1);
  cap.finish();await new Promise(r=>setImmediate(r));
  assert.deepEqual(sent,[e.id]);assert.deepEqual(links,[]);
});

test("la primera pausa pendiente separa el turno aunque el parcial llegue tras otra pausa interna",async t=>{
  const {cap,sent}=harness(t);
  cap.frame(new Int16Array(3200).fill(501),true,true);
  cap.words(1,"baja",false,false,200,true);cap.observe(event(),1);
  for(const sample of [502,503]){
    cap.frame(new Int16Array(3200),false,true);
    cap.frame(new Int16Array(3200).fill(sample),true,true);
  }
  cap.words(2,"cierra la ventana",false,false,600,true);cap.observe(event(),2);
  cap.finish();
  const samples=[];
  for(const {body} of sent){
    const {clips}=readRecording(await bytes(body),Date.now(),true);
    samples.push([...new Set(new Int16Array(await clips.order.arrayBuffer(),44).filter(Boolean))]);
  }
  assert.deepEqual(samples,[[501],[502,503]]);
});

test("61ef336f · la pregunta opcional conserva salida y respuesta sin crear permiso",async t=>{
  const {cap,sent}=harness(t);
  const op=event({tool:"create_agenda_block",result:"verified",ms:2608});
  cap.frame(frame,true,true);cap.words(5,"bloquea la tarde",false);cap.observe(op,5);
  cap.frame(new Int16Array(3200),false,true);
  cap.remote(new Int16Array(3200).fill(601),true);
  cap.frame(new Int16Array(3200),false,false);
  cap.output("Listo. ¿Quiere agregar",false);
  cap.remote(new Int16Array(12800),false);
  cap.remote(new Int16Array(3200).fill(602),true);
  cap.output(" un motivo?",false);
  cap.frame(new Int16Array(3200).fill(700),true,true);
  cap.words(6,"capacitación",false,false,200,true);
  cap.observe(event({tool:"set_agenda_block_reason",result:"verified",flow:op.flow}),6);
  cap.finish();
  const [a,b]=await Promise.all(sent.map(async x=>readRecording(await bytes(x.body),Date.now(),true)));
  assert.equal(a.info.capture.cut,"");
  assert.equal(b.info.question,"Listo. ¿Quiere agregar un motivo?");
  assert.equal(b.info.offer,"");
  assert.equal(b.info.live,"capacitación");
  for(const [kind,values] of [["order",[400]],["question",[601,602]],["reply",[700]]]){
    const pcm=new Int16Array(await b.clips[kind].arrayBuffer(),44);
    assert.deepEqual([...new Set(pcm.filter(Boolean))],values);
  }
});
test("la interrupción real conserva la continuación limpia del mismo turno solo para revisión",async t=>{
  for(const issue of ["overlap","interrupted"]){
    const {cap,sent}=harness(t);
    cap.frame(frame,true,true);cap.words(4,"de las",false);
    if(issue==="overlap")cap.frame(new Int16Array(3200).fill(999),true,false);
    else cap.disconnect();
    cap.frame(new Int16Array(3200).fill(600),true,true);
    cap.words(4,"de las diez hasta las once",false);
    cap.observe(event(),4);cap.finish();
    const rec=readRecording(await bytes(sent[0].body),Date.now(),true);
    assert.equal(rec.info.capture.cut,issue);
    const pcm=new Int16Array(await rec.clips.order.arrayBuffer(),44);
    assert.deepEqual([...new Set(pcm.filter(Boolean))],[400,600]);
  }
});
test("un nuevo turno de Live no se diagnostica como desconexión del dispositivo",async t=>{
  const {cap,sent}=harness(t);
  cap.frame(frame,true,true);cap.words(4,"desde",false);cap.observe(event(),4);
  cap.words(5,"las diez",false,false,0,true);
  cap.frame(new Int16Array(3200).fill(500),true,true);
  cap.words(5,"las diez a las once",true);cap.observe(event(),5);cap.finish();
  const a=readRecording(await bytes(sent[0].body),Date.now(),true);
  assert.equal(a.info.capture.cut,"boundary");
  assert.equal(sent.length,2);
});

test("pregunta real sin respuesta al colgar, salida anidada y controles de privacidad",async t=>{
  for(const mode of ["pregunta","texto","cancelada","afirmación","desconexión","vencida","otra ficha","revocada"]){
    const {cap,sent,say,state}=harness(t);
    say(1,"bloquea");cap.target(1,6);cap.observe(event(),1);
    cap.outputEvent({type:"response.event",event:{type:"response.output_audio_transcript.done",
      response_id:"r",transcript:mode==="afirmación"?"Lo guardé.":"¿Quiere agregar un motivo?"}});
    if(mode!=="texto")cap.remote(frame,true);
    if(mode==="cancelada")cap.outputEvent({type:"response.cancelled"});
    if(mode==="desconexión")cap.disconnect();
    if(mode==="vencida"){
      const now=Date.now();const clock=t.mock.method(Date,"now",()=>now+36000);
      cap.remote(frame,false);clock.mock.restore();
    }
    if(mode==="otra ficha")state.scope="otra";
    if(mode==="revocada")cap.stop();
    cap.finish();
    if(mode==="otra ficha"||mode==="revocada"){assert.equal(sent.length,0);continue;}
    const raw=await bytes(sent[0].body),r=readRecording(raw,Date.now(),true);
    assert.equal(!!r.clips.question,mode==="pregunta",mode);
    assert.equal(r.clips.reply,undefined);
    assert.equal(readRecording(raw),null);
    assert.equal(r.info.offer,"");
  }
});

test("una pregunta hablada no se asigna a otra ficha, turno saltado o respuesta de otra sesión",async t=>{
  for(const mode of ["ficha","salto","sesión","otra salida"]){
    const {cap,sent,say,state}=harness(t);
    say(1,"abre");cap.target(1,7);cap.observe(event(),1);
    cap.outputEvent({type:"session.output_transcript.delta",response_id:"x",delta:"¿A qué hora?"});
    cap.remote(frame,true);
    if(mode==="sesión")state.scope="otra";
    if(mode==="otra salida")cap.outputEvent({type:"session.output_transcript.done",response_id:"y",transcript:"Listo."});
    const n=mode==="salto"?3:2;
    say(n,"a las diez");
    if(mode==="ficha")cap.target(n,8);
    cap.observe(event(),n);cap.finish();
    for(const {body} of sent){
      const r=readRecording(await bytes(body),Date.now(),true);
      if(r.info.capture.turn===n)assert.equal(r.clips.reply,undefined,mode);
    }
  }
});
test("Android · el silencio de entrada de la media dúplex conserva la pista remota sin alimentar el transcriptor",async t=>{
  const {attachTranscriptRecovery}=await import("../lib/niza-transcript-recovery.ts");
  const old=globalThis.document;
  globalThis.document={addEventListener(){},removeEventListener(){},hidden:false};

  const track={enabled:true,readyState:"live"},mic={getAudioTracks:()=>[track]},remote={getAudioTracks:()=>[{enabled:true,readyState:"live"}]};
  const node={connect(){},disconnect(){}},processors={};
  const ctx={state:"running",createMediaStreamSource:()=>node,createChannelMerger:()=>node,
    createScriptProcessor:n=>processors[n]={...node},createGain:()=>({...node,gain:{}}),async close(){}};
  const {cap,say,sent}=harness(t);
  say(5,"bloquea");cap.observe(event(),5);
  const stop=attachTranscriptRecovery(ctx,()=>({mic,remote,quiet:false,valid:track.enabled,outputOnly:!track.enabled}),
    {tick(){},interrupt(){},frame(){assert.fail("micrófono silenciado")}},cap);
  t.after(()=>{stop();if(old)globalThis.document=old;else delete globalThis.document});
  track.enabled=false;
  const buffer={inputBuffer:{sampleRate:16000,numberOfChannels:2,getChannelData:()=>new Float32Array(2048).fill(.2)}};
  processors[1024].onaudioprocess(buffer);
  processors[2048].onaudioprocess(buffer);
  cap.outputEvent({type:"session.output_transcript.done",transcript:"¿Algún motivo?"});
  track.enabled=true;
  say(6,"reunión");cap.observe(event(),6);cap.finish();
  const r=readRecording(await bytes(sent.at(-1).body),Date.now(),true);
  assert.equal(r.clips.question.size,4140);assert.equal(r.info.live,"reunión");
});

test("iOS · una pausa breve solo separa dos parciales si Live corrobora la duración y cambia el turno",async t=>{
  for(const span of [200,0,510]){
    const {cap,sent}=harness(t);
    cap.frame(frame,true,true);cap.words(4,"desde",false,false,200,true);cap.observe(event(),4);
    cap.frame(new Int16Array(1920),false,true);
    cap.frame(new Int16Array(3200).fill(500),true,true);
    cap.words(5,"las diez",false,false,span,true);cap.observe(event(),5);cap.finish();
    assert.equal(sent.length,span===200?2:1);
    if(span!==200)continue;
    for(const [i,entry] of sent.entries()){
      const r=readRecording(await bytes(entry.body),Date.now(),true);
      assert.equal(r.info.capture.turn,4+i);assert.equal(r.info.capture.cut,"");
      assert.deepEqual([...new Set(new Int16Array(await r.clips.order.arrayBuffer(),44).filter(Boolean))],[400+100*i]);
    }
  }
});

test("0d966498 · la operación de cierre conserva voz propia y salida sin pregunta",async()=>{
  const {checkTurnAudio}=await import("../scripts/check-niza-turn-audio.mjs");
  for(const profile of ["pc","android","ios"])assert.equal(await checkTurnAudio(profile),3);
});

test("la reserva de inicio pierde validez al cambiar de contexto, superponerse o vencer",async t=>{
  for(const mode of ["contexto","ficha","mezcla","vencida","nueva","interrumpida","detener"]){
    const {cap,sent,state}=harness(t);
    cap.frame(frame,true,true);cap.words(1,"entrada",false);cap.target(1,1);
    cap.frame(new Int16Array(3200),false,true);
    cap.words(2,"siguiente",false,false,200,true);cap.observe(event(),2);
    if(mode==="contexto")state.scope="otro";
    if(mode==="ficha")cap.target(2,2);
    if(mode==="mezcla")cap.frame(frame,true,false);
    if(mode==="interrumpida")cap.disconnect();
    if(mode==="nueva")cap.words(3,"tercera",false,false,0,true);
    if(mode==="detener")cap.stop();
    const now=Date.now(),clock=t.mock.method(Date,"now",()=>now+(mode==="vencida"?350:0));
    cap.frame(frame,true,true);cap.finish();clock.mock.restore();
    assert.equal(sent.length,0,mode);
  }
});

test("dos salidas habladas y una respuesta, sin usar la voz remota como orden",async t=>{
  const {cap,sent,say}=harness(t);
  say(1,"prueba");cap.observe(event(),1);
  cap.output("Primera.",true,"a");cap.remote(new Int16Array(3200).fill(800),true);
  cap.output("¿Segunda?",true,"b");cap.remote(new Int16Array(3200).fill(900),true);
  say(2,"respuesta");cap.observe(event(),2);
  cap.output("Terminé.",true,"c");cap.remote(new Int16Array(3200).fill(901),true);
  cap.finish();
  const [a,b]=await Promise.all(sent.map(async x=>readRecording(await bytes(x.body),Date.now(),true)));
  const samples=async clip=>[...new Set(new Int16Array(await clip.arrayBuffer(),44).filter(Boolean))];
  assert.deepEqual(await samples(a.clips.output),[800,900]);
  assert.deepEqual(await samples(b.clips.question),[900]);
  assert.deepEqual(await samples(b.clips.reply),[400]);
  assert.deepEqual(await samples(b.clips.output),[901]);
  const raw=await bytes(sent[1].body);
  assert.equal(readRecording(raw.slice(0,-1),Date.now(),true),null);
  assert.equal(readRecording(raw),null);
});

test("una salida sin transcripción se escucha solo en la biblioteca autorizada",async t=>{
  for(const enabled of [true,false]){
    const {cap,sent,say}=harness(t,enabled);
    say(1,"orden");cap.observe(event({result:"failed",signal:"unknown"}),1);
    cap.remote(frame,true);cap.finish();
    const r=readRecording(await bytes(sent[0].body),Date.now(),enabled);
    assert.equal(!!r.clips.output,enabled);
    assert.equal(r.clips.reply,undefined);
  }
});

test("voz simultánea solo con inicio de Live y canal local diferenciado, sin habilitar ensayos",async t=>{
  const {reviewOnly}=await import("../lib/niza-audio-incident.ts");
  for(const mode of ["simultánea","solo eco","sin inicio","recuperada","desconectada","otro turno","otra ficha"]){
    const {cap,sent}=harness(t);
    if(mode!=="sin inicio")cap.outputEvent({type:"input_audio_buffer.speech_started"});
    cap.frame(frame,true,false,mode!=="solo eco");
    cap.outputEvent({type:"input_audio_buffer.speech_stopped"});
    if(mode==="desconectada")cap.disconnect();
    if(mode==="otra ficha"){cap.target(1,5);cap.target(1,6);}
    cap.words(1,"control",false,mode==="recuperada",200,true);
    const next=mode==="otro turno"?2:1;
    if(next===2)cap.words(2,"otra",false,false,200,true);
    cap.observe(event(),next);cap.finish();
    assert.equal(sent.length,mode==="simultánea"?1:0,mode);
    if(sent.length){
      const r=readRecording(await bytes(sent[0].body),Date.now(),true);
      assert.equal(r.info.capture.cut,"mixed");
      assert.ok(reviewOnly(r.info));
    }
  }
});

test("La salida de Niza conserva el último segmento aislado para revisión sin heredarlo a otro turno",async t=>{
 const {cap,sent}=harness(t);
 cap.frame(frame,true,true);cap.disconnect(true);cap.disconnect(true);
 cap.words(1,"mostrar",true);cap.observe(event(),1);cap.finish();
 assert.equal(sent.length,1);
 assert.equal(readRecording(await bytes(sent[0].body),Date.now(),true).info.capture.cut,"overlap");
 const b=harness(t);b.cap.frame(frame,true,true);b.cap.disconnect(true);b.cap.disconnect();
 b.cap.words(1,"mostrar",true);b.cap.observe(event(),1);b.cap.finish();assert.equal(b.sent.length,0);
});
