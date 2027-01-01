import test from "node:test";
import assert from "node:assert/strict";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";

const tool="send_budget_email",question="¿Envío el presupuesto al correo cuenta@example.test?";
test("86cf12b9 · la orden posterior a la pregunta no depende del acento en sí",()=>{
  for(const text of ["si, mándaselo","si envíalo al mismo correo","Si, por favor manda el presupuesto al correo del paciente"]){
    const r=new ReviewReply();
    r.offered("q",1,question,tool);
    r.hear(1,text);
    assert.equal(r.agreed("q"),false);
    r.hear(2,text);
    assert.equal(r.agreed("q"),true,text);
    r.grant("q");
    assert.equal(r.stands("q"),true);
    r.hear(3,"No lo envíes");
    assert.equal(r.stands("q"),false);
  }
  for(const text of ["si mañana","¿Si, mándaselo?","si mándaselo a otro correo","si mándaselo a Juan","si mándaselo pero espera","si manda el presupuesto 99","si mándaselo por WhatsApp","si mándaselo cuando vuelva"]){
    const r=new ReviewReply();r.offered("q",1,question,tool);r.hear(2,text);
    assert.equal(r.agreed("q"),false,text);
  }
});

test("la respuesta vincula solo el mismo permiso, paciente, folio y revisión una vez",()=>{
  const tickets=new VoiceConfirmationTurns(askVoiceConfirmation,()=>1,()=>2);
  const target={patientId:7,budgetId:50,reviewId:"synthetic"};
  const permit=tickets.ask(tool,target,question);
  const args={...target,confirmationId:permit.confirmationId};
  assert.deepEqual(tickets.pendingBudgetMail(tickets.active().args,7),args);
  assert.equal(tickets.pendingBudgetMail(args,8),undefined);
  for(const changed of [{patientId:8},{budgetId:51},{reviewId:"other"},{confirmationId:"unknown"}])
    assert.equal(tickets.pendingBudgetMail({...args,...changed},7),undefined);
  assert.equal(takeVoiceConfirmation(tool,args),true);
  assert.equal(takeVoiceConfirmation(tool,args),false);
});

// El recorrido registró un parcial y un solapamiento, no el texto exacto.
// Las frases y el audio de estos casos son sintéticos.
function rig(){
  let now=1,stamp=null,calls=0,resolve,accepted=[],scope="A",id="offer";
  const reply=new ReviewReply();reply.offered(id,1,question,tool);
  const r=new TranscriptRecovery({
    scope:()=>scope,question:()=>id,valid:()=>true,now:()=>now,stamp:()=>stamp,
    isolatedAnswer:()=>({scope,turn:1,question:id,budgetMail:true,partial:""}),
    newVoice(){},suspendAuthority(){},observe(){},
    sameAnswer:(partial,full)=>reply.completesDelivery(id,partial,full),
    transcribe:async()=>{calls++;return new Promise(done=>{resolve=done})},
    accept:(s,text)=>{accepted.push([s.partial,text]);return true;}
  });
  const frames=(ms,voice=false,isolated=true)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,isolated)}};
  const partial=(text,begin=false)=>{stamp={turn:2,partial:text,scope,question:id,budgetMail:true};r.partial(stamp,begin)};
  frames(800);frames(400,false,false);
  return {frames,partial,accepted,get calls(){return calls},switch:()=>id="another",move:()=>scope="B",
    async finish(text){resolve?.(text);await new Promise(done=>setImmediate(done))}};
}

test("un inicio rápido con parcial nativo que crece mantiene el respaldo de la misma respuesta",async()=>{
  const a=rig();
  a.frames(140);a.frames(300,true);a.partial("S",true);a.frames(1400);
  assert.equal(a.calls,1);
  a.partial("Si, mánda");await a.finish("Si, mándaselo");
  assert.equal(a.calls,1);
  assert.deepEqual(a.accepted,[["Si, mánda","Si, mándaselo"]]);
});

test("sin palabras, con solapamiento, rectificación o cambio de contexto no se recupera un sí",async()=>{
  for(const gap of [140,400]){
    const a=rig();a.frames(gap);a.frames(320,true);a.frames(1600);
    assert.equal(a.calls,0);
  }
  for(const change of [a=>a.switch(),a=>a.move(),a=>a.partial("Sí, no lo envíes")]){
    const a=rig();a.frames(140);a.frames(320,true);a.partial("Sí",true);a.frames(1400);
    change(a);await a.finish("Sí");assert.deepEqual(a.accepted,[]);
  }
  const b=rig();b.frames(140);b.frames(160,true);b.partial("S",true);
  b.frames(20,true,false);b.frames(1800);await b.finish("Sí");
  assert.deepEqual(b.accepted,[]);
});

test("la ampliación del parcial puede cambiar el sentido de la respuesta",()=>{
  for(const [prefix,full] of [["si","si manda el presupuesto se pierde"],
    ["si manda","si manda el presupuesto se pierde"],["si mándaselo","si mándaselo hoy en la noche"],
    ["si mándaselo","si mándaselo a otra persona"]]){
    for(const granted of [false,true]){
      const r=new ReviewReply();
      r.offered("q",1,question,tool);r.hear(2,prefix);
      if(granted)r.grant("q");
      r.hear(2,full);
      assert.equal(r.agreed("q"),false,full);
      assert.equal(r.stands("q"),false,full);
    }
  }
});
