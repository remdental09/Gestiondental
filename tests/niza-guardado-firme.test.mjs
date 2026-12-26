import test from "node:test";
import assert from "node:assert/strict";
import {namesReviewSave,reviewSaveStands,sameReviewAnswer,withdrawsReviewSave} from "../lib/niza-review-acceptance.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation} from "../lib/live-voice-confirm.ts";

const accepted={turn:7,text:"Sí, guárdala",withdrawals:2};
test("una orden aceptada resiste ruido y conversación ajena, y la retiran un no o una corrección",()=>{
  for(const text of ["","Gracias","Muchas gracias, Niza","Enjuágate la boca","Sí"])
    assert.equal(reviewSaveStands(accepted,{turn:8,text,withdrawals:2}),true,text);
  for(const text of ["No","No, espera","No la guardes","Detente","Corrige la pieza","Falta la anestesia","Era otro paciente","Pero cambia la fecha","Cancela"])
    assert.equal(reviewSaveStands(accepted,{turn:8,text,withdrawals:2}),false,text);
  assert.equal(reviewSaveStands(accepted,{turn:7,text:"Sí, guárdala, pero agrega sutura",withdrawals:2}),false);
  // «No la guardes» y después «Gracias»: la negativa sigue valiendo.
  assert.equal(reviewSaveStands(accepted,{turn:9,text:"Gracias",withdrawals:3}),false);
});
test("solo una orden que nombra el guardado vale sin el cierre de la frase",()=>{
  for(const text of ["Guárdala","Sí, guárdala","Guarda la evolución por favor"])assert.equal(namesReviewSave(text),true,text);
  for(const text of ["Sí","Dale","No la guardes","Guárdala después","Sí, guárdala pero cambia la pieza"])assert.equal(namesReviewSave(text),false,text);
});
test("el respaldo acepta la misma respuesta cortada, nunca una contradicción",()=>{
  for(const [partial,full] of [["Guárd","Guárdala."],["Guárdalo","Sí, guárdala"],["Sí","Sí, guarda la evolución"]])
    assert.equal(sameReviewAnswer(partial,full),true,partial+full);
  for(const [partial,full] of [["Guárdala","No la guardes"],["No","Sí"],["Sí","Sí, pero cambia la pieza"],["Corrige","Sí"],["Ana","Sí"]])
    assert.equal(sameReviewAnswer(partial,full),false,partial+full);
  assert.equal(withdrawsReviewSave("Sí, guárdala"),false);
});
async function recover(partial,full){
  let now=100,stamp=null,accepts=0;
  const events=[];
  const r=new TranscriptRecovery({scope:()=>"A",question:()=>"q",now:()=>now,stamp:()=>stamp,valid:()=>true,
    newVoice(){},suspendAuthority(){},observe(state){events.push(state);},transcribe:async()=>full,
    sameAnswer:sameReviewAnswer,accept(){accepts++;return true;}});
  const run=(ms,voice=false)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,true);}};
  run(600);run(400,true);stamp={turn:2,partial,scope:"A",question:"q"};r.partial(stamp,true);run(1600);
  await new Promise(done=>setImmediate(done));
  return {accepts,last:events.at(-1),conflict:r.conflicted("q")};
}
test("audio recuperado: cortado se acepta y contradictorio impide guardar con lo parcial",async()=>{
  assert.deepEqual(await recover("Guárd","Guárdala."),{accepts:1,last:"recovered",conflict:false});
  assert.deepEqual(await recover("Guárdala","No la guardes"),{accepts:0,last:"discarded",conflict:true});
});
test("sin cierre la orden sigue atada a su propuesta, turno y ficha",()=>{
  let scope=1;
  const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>3,()=>scope);
  const args={patientId:101,reviewId:"r",revision:"v1"};
  const offer=c.ask("save_clinical_review",args,"¿Guardo la evolución de Ficha Ficticia?");
  const exact={...args,confirmationId:offer.confirmationId};
  const reply={turn:4,scope:1,text:"Guárdala",fresh:false,final:false,stale:false};
  assert.equal(c.directReviewAnswer(exact,reply),true);
  for(const change of [{turn:3},{turn:5},{scope:2},{fresh:true},{stale:true},{text:"No la guardes"},{text:"¿Guárdala?"}])
    assert.equal(c.directReviewAnswer(exact,{...reply,...change}),false,JSON.stringify(change));
  assert.equal(c.directReviewAnswer({...exact,revision:"v2"},reply),false);
  scope=2;assert.equal(c.directReviewAnswer(exact,reply),false);
});
