import test from "node:test";
import assert from "node:assert/strict";
import {PendingReviewRepeat,exactReviewRepeat} from "../lib/live-evolution-consent.ts";
import {lateVoiceAffirmation} from "../lib/live-voice-confirm.ts";
const start={type:"input_audio_buffer.speech_started",item_id:"b"};
const delta=delta=>({type:"session.input_transcript.delta",item_id:"b",delta});
const done=transcript=>({type:"session.input_transcript.done",item_id:"b",transcript});
test("solo una orden explícita de evolución reconoce la muletilla",()=>{
 const text="Eh, sí, guarda la evolución. Guárdala.";
 assert.equal(lateVoiceAffirmation("save_clinical_review",text),true);
 assert.equal(lateVoiceAffirmation("save_budget_draft",text),false);
 for(const phrase of ["Eh, sí","guarda","¿Guárdala?","Guárdala mañana","No, no guardes","Sí, pero cambia la pieza","Guarda la de otra ficha","Guárdala y envía la receta","Guárdala, no"])assert.equal(exactReviewRepeat(phrase),false,phrase);
});
test("reiteración completa, asociada al mismo segmento, sin repetir la orden inicial",()=>{
 const r=new PendingReviewRepeat();r.mic();r.input(start);r.input(delta("Guár"));
 assert.equal(r.matches("Guárdala."),false);
 r.input(done("Guárdala."));assert.equal(r.matches("Guárdala."),true);
 assert.equal(r.matches("otra frase"),false);
 r.input({...start,item_id:"c"});assert.equal(r.matches("Guárdala."),false);
});
test("una rectificación, pregunta, final ajeno o tercera intervención no reactivan el guardado",()=>{
 for(const list of [[done("Guárdala")],[start,delta("No"),done("Guárdala")],[start,delta("Espera"),done("Guárdala")],[start,{...done("Guárdala"),item_id:"otro"}],[start,done("Guárdala?")],[start,done("Guárdala"),done("Guárdala")],[start,start,done("Guárdala")],[start,done("Guárdala"),delta(" pero")]]){
  const r=new PendingReviewRepeat();for(const e of list)r.input(e);
  assert.equal(r.matches("Guárdala"),false);
 }
 const r=new PendingReviewRepeat();r.input(start);r.input(done("Guárdala"));r.mic();assert.equal(r.matches("Guárdala"),false);
});
test("un conflicto del rescate solo admite evaluar el final identificado de la segunda frase",()=>{
 for(const item_id of ["b","anterior",undefined]){
  const r=new PendingReviewRepeat();r.input(start);
  r.conflict({...done("Guárdala"),item_id});
  r.input(done("Guárdala"));assert.equal(r.matches("Guárdala"),item_id==="b");
 }
});
