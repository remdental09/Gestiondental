import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {learningReport} from "../lib/niza-learning.ts";
import {validOperation} from "../lib/niza-operations.ts";

test("una respuesta tardía pertenece a su orden aunque ya se esté oyendo otra",()=>{
  const f=fixture();
  f.say("Sube","a");
  f.send("response.event",{event:{type:"response.created",response:{id:"secreto"}}});
  f.say("Baja","b");
  const owner=f.monitor.voice.bind({event:{response_id:"secreto"}},"hands");
  const first=f.tool("up",owner);
  f.send("response.event",{event:{type:"response.done",response:{id:"secreto"}}});
  f.move("down",f.monitor.voice.bind({event:{response_id:"b"}},"hands"));
  first.finish({done:true,moved:true});
  assert.deepEqual(f.finish().map(r=>r.result),["intent_met","intent_met"]);
});
test("una llamada anterior a la frase se vincula al final, incluso con envoltorio",()=>{
  const f=fixture();
  f.send("input_audio_buffer.speech_started");
  f.move("up",f.monitor.voice.bind({event:{response_id:"x"}},"hands"));
  f.send("response.event",{event:{type:"conversation.item.input_audio_transcription.completed",transcript:"Sube",item_id:"secreto"}});
  const rows=f.finish();
  assert.deepEqual(rows.map(r=>r.result),["intent_met"]);
  assert.ok(rows[0].points.some(p=>p.stage==="link_scroll_screen"));
});
test("las herramientas sin palabras y los fragmentos no reconocidos siguen visibles",()=>{
  const f=fixture("ios");
  f.move("up",f.monitor.voice.bind({event:{response_id:"x"}},"hands"));
  f.send("input_audio_buffer.speech_started");
  f.delta("PRIVADO",300);
  assert.deepEqual(f.finish().map(r=>r.result),["intent_unclear","intent_unclear"]);
  const report=learningReport(f.events);
  assert.deepEqual(report.voiceOrders.map(r=>[r.input,r.links]),[["voice_missing",["assist_scroll_screen"]],["voice_partial",[]]]);
  assert.doesNotMatch(JSON.stringify(report),/PRIVADO|secreto/);
});
test("el ruido sin palabras no genera órdenes y la repetición de un evento no duplica fragmentos",()=>{
  const f=fixture();
  f.send("input_audio_buffer.speech_started");f.send("input_audio_buffer.speech_stopped");
  for(let i=0;i<2;i++)f.send("session.input_transcript.delta",{delta:"Sub",event_id:"secreto"});
  f.delta("e",300);f.move("up");
  f.send("input_audio_buffer.speech_started");f.send("session.input_transcript.done",{transcript:""});
  assert.deepEqual(f.finish().map(r=>r.result),["intent_met"]);
});
test("una lectura auxiliar no ocupa el lugar de una orden y no se reutiliza el efecto",()=>{
  const f=fixture();
  f.say("Sube y sube","uno");
  f.monitor.begin("look_at_screen","hands",performance.now(),()=>[]).finish({done:true});
  f.move("up");f.finish();
  assert.deepEqual(learningReport(f.events).voiceOrders.map(x=>[x.result,x.links]),[
    ["intent_met",["link_scroll_screen","assist_look_at_screen"]],["omitted",[]]
  ]);
});
test("veintitrés herramientas en varios turnos, sin final y sin reiniciar la sesión",()=>{
  const f=fixture("ios");
  for(let i=0;i<23;i++){
    f.delta(i%2?"Baja":"Sube",i*2000);
    f.move(i%2?"down":"up",f.monitor.voice.bind({event:{response_id:String(i)}},"hands"));
  }
  const reviews=f.finish();
  assert.equal(reviews.length,23);
  assert.ok(reviews.every(r=>r.result==="intent_met"&&r.points.filter(p=>p.stage==="link_scroll_screen").length===1));
  assert.equal(learningReport(f.events).voiceOrders.reduce((n,r)=>n+r.count,0),23);
});

test("asocia consultas frecuentes sin inventar éxito con respuestas inconclusas",()=>{
  const f=fixture();
  const cases=[
    ["Busca las evoluciones de ayer","find_evolutions_by_date","want_history"],
    ["Consulta las confirmaciones de agenda","agenda_confirmations","want_confirmations"],
    ["Revisa el manual de SpeakDent","consult_speakdent_manual","want_manual"],
    ["Dime el estado del presupuesto","get_budget_operation_status","want_budget_status"]
  ];
  for(const [phrase,tool] of cases){
    f.say(phrase,tool);
    f.monitor.begin(tool,"hands",performance.now(),()=>[]).finish({});
  }
  f.finish();
  const orders=learningReport(f.events).voiceOrders;
  assert.deepEqual(orders.map(o=>[o.goal,o.links]),cases.map(([,tool,g])=>[g,["link_"+tool]]));
  assert.ok(orders.every(o=>o.result!=="intent_met"));
});
test("el ruido entre la orden y la ejecución no desvía la herramienta",()=>{
  const f=fixture();f.say("Sube","a");
  f.send("input_audio_buffer.speech_started");f.send("input_audio_buffer.speech_stopped");
  f.move("up",f.monitor.voice.bind({event:{response_id:"x"}},"hands"));
  assert.deepEqual(f.finish().map(e=>e.result),["intent_met"]);
});
function fixture(platform="pc"){
  const events=[],build=Date.now()-1000;
  const monitor=new ClinicalMonitor(e=>events.push({...e,platform,build}));
  const intent=monitor.intent,mode="hands";
  intent.voiceSession(mode);
  const send=(type,fields={})=>monitor.voice.event({type,...fields},mode);
  const delta=(delta,start_ms)=>send("session.input_transcript.delta",{delta,start_ms,end_ms:start_ms+150});
  const say=(transcript,item_id)=>send("session.input_transcript.done",{transcript,item_id});
  const tool=(direction,id)=>monitor.begin("scroll_screen",mode,performance.now(),()=>[],undefined,{direction},id);
  const move=(direction,id)=>tool(direction,id).finish({done:true,moved:true});
  const finish=()=>{
    monitor.stop("closed");
    assert.ok(events.every(e=>validOperation(e)));
    assert.doesNotMatch(JSON.stringify(events),/PRIVADO|secreto/);
    return events.filter(e=>e.tool==="intent_review"&&e.result!=="voice_connected");
  };
  return {send,delta,say,move,tool,finish,monitor,events};
}
for(const platform of ["pc","ios","android"])test(platform+" separa tres frases con solo fragmentos y pausas de audio",()=>{
  const f=fixture(platform);
  f.delta("Baja",100);f.move("down");
  f.delta("Sube",2400);f.move("down");
  f.delta("Lista los botones",5000);
  assert.deepEqual(f.finish().map(e=>e.result),["intent_met","different_action","omitted"]);
});
test("no confunde dos órdenes idénticas con la repetición de un final",()=>{
  const f=fixture();
  f.say("Sube","uno");f.move("up");f.say("Sube","uno");
  f.say("Sube","dos");f.move("up");
  assert.deepEqual(f.finish().map(e=>e.result),["intent_met","intent_met"]);
});
