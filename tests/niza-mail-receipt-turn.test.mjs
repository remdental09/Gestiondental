import test from "node:test";
import assert from "node:assert/strict";
import {IntentMonitor} from "../lib/niza-intent.ts";
import {VoiceTurns} from "../lib/niza-voice-turns.ts";

function fixture({result="mail_sent",ack=true,previous=false}={}){
  const rows=[];
  const intent=new IntentMonitor((report,turn)=>{if(turn)rows.push({turn,...report});});
  const voice=new VoiceTurns(intent);
  intent.voiceSession("hands");
  const input=(id,text,final=false)=>voice.event({type:final?"session.input_transcript.done":"session.input_transcript.delta",
    item_id:id,...(final?{transcript:text}:{delta:text})},"hands",true);
  const {turn}=input("one","Envía el presupuesto");
  voice.event({type:"response.created",response:{id:"response-A"}},"hands");
  const origin=voice.bind({response_id:"response-A",item:{call_id:"call-A"}},"hands");
  assert.equal(turn,origin);
  const finish=intent.call("send_budget_email",performance.now(),{},origin);
  finish({result,signal:"none",flow:"flow-A",points:[
    ...ack?[{stage:"mail_ack",code:"ok"}]:[],{stage:"effect",code:"ok"},
    ...previous?[{stage:"receipt_previous",code:"ok"}]:[]
  ]});
  return {input,voice,intent,end:()=>{voice.stop();intent.stop("closed");return rows;}};
}

test("86cf12b9 · la salida conserva la identidad de la respuesta aunque llegó otro parcial",()=>{
  for(const frame of [{response_id:"response-A"},{call_id:"call-A"}]){
    const f=fixture();
    f.input("two","Envíalo");
    f.voice.reply(frame,"Presupuesto enviado.");
    const [first,next]=f.end();
    assert.equal(first.result,"intent_met");
    assert.equal(first.flow,"flow-A");
    assert.ok(first.points.some(p=>p.stage==="said_done"&&p.code==="ok"));
    assert.ok(!next.points.some(p=>p.stage==="said_done"||p.stage==="link_send_budget_email"));
    assert.notEqual(next.result,"intent_met");
    assert.doesNotMatch(JSON.stringify([first,next]),/response-A|call-A|Presupuesto enviado/);
  }
});
test("86cf12b9 · un fragmento sin identidad no acredita otro envío ni desmiente el recibo",()=>{
  const f=fixture();
  f.input("two","Envíalo");
  f.intent.reply("Presupuesto enviado.");
  const [first,next]=f.end();
  assert.equal(first.result,"intent_met");
  assert.equal(next.result,"intent_unclear");
  assert.equal(next.signal,"intent_receipt");
  assert.ok(next.points.some(p=>p.stage==="mail_reply_unbound"&&p.code==="uncertain"));
  assert.ok(!next.points.some(p=>p.stage==="link_send_budget_email"));
});
test("sin acuse nuevo o con otra orden inequívoca se conserva la alerta de anuncio sin respaldo",()=>{
  for(const options of [{result:"blocked"},{result:"mail_previous"},{previous:true},{ack:false},{final:true},{explicit:true}]){
    const f=fixture(options);
    f.input("two",options.explicit?"Manda el presupuesto 81":"Envíalo",options.final);
    f.intent.reply("Presupuesto enviado.");
    assert.equal(f.end().at(-1).result,"unsupported_claim");
  }
});
