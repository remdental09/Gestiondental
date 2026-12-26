import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {mobileVoiceQuestions,takeVoiceConfirmation,pendingVoiceConfirmation,VOICE_CONFIRM_TTL_MS} from "../lib/live-voice-confirm.ts";
const name="save_clinical_review", args={patientId:701234,reviewId:"private-fixture-review",revision:"private-fixture-revision"};
const question="¿Guardo la evolución?";
function setup({now=Date.now()}={}){
  let turn=6,scope=1;
  const c=new VoiceConfirmationTurns(mobileVoiceQuestions(()=>turn),()=>turn,()=>scope);
  const q=c.ask(name,args,question,now);
  const call={...args,confirmationId:q.confirmationId};
  const ticket=c.candidate(name,call,turn,scope,true);
  const reply=(over={})=>({turn,scope,final:true,fresh:false,stale:false,text:"Guarda",...over});
  return {c,call,ticket,reply,next:()=>++turn,move:()=>++scope,q};
}
function audited(fn,want){let seen;const value=fn(reason=>{seen=reason;});assert.equal(seen,want);return value;}

test("validación 1 informa la condición exacta que rechaza un final válido pero fuera de turno",()=>{
 const a=setup();a.next();a.next();
 assert.equal(a.c.resolve(a.ticket,a.reply(),name,a.call),"rejected");
 assert.equal(audited(audit=>a.c.resolve(a.ticket,a.reply(),name,a.call,audit),"review_turn_after"),"rejected");
 assert.equal(pendingVoiceConfirmation(name,a.call),true,"no consume una autorización rechazada");
});
test("validación 1 separa origen, turno, permiso, argumentos, negativa y final",()=>{
 const a=setup();a.next();
 const check=(reply,call,reason,status="rejected")=>assert.equal(audited(audit=>a.c.resolve(a.ticket,a.reply(reply),name,call??a.call,audit),reason),status);
 check({stale:true},null,"review_provider_stale");
 check({scope:2},null,"review_scope_changed");
 check({turn:5},null,"review_turn_before");
 check({turn:6},null,"review_turn_same","wait");
 check({}, {...a.call,confirmationId:"different"},"review_confirmation_wrong");
 check({}, {...a.call,confirmationId:undefined},"review_confirmation_missing");
 check({}, {...a.call,revision:"changed"},"review_revision_mismatch");
 check({}, {...a.call,patientId:701235},"review_patient_mismatch");
 check({}, {...a.call,reviewId:"changed"},"review_id_mismatch");
 check({}, {...a.call,answer:"private-model-answer"},"review_model_answer");
 check({text:"No, no guardes"},null,"review_declined");
 check({fresh:true},null,"review_fresh_input","wait");
 check({final:false},null,"review_final_missing","wait");
 check({text:"Un dato adicional"},null,"review_reply_not_affirmative");
 check({},null,undefined,"confirmed");
 assert.equal(takeVoiceConfirmation(name,a.call),true);assert.equal(takeVoiceConfirmation(name,a.call),false);
 check({},null,"review_permission_absent");
});
test("validación 2 informa el motivo del rechazo recuperado sin confundir permiso con contenido",()=>{
 const a=setup();a.next();
 assert.equal(audited(audit=>a.c.matchesRecovered(name,a.call,a.reply({stale:true}),audit),"review_provider_stale"),false);
 assert.equal(audited(audit=>a.c.matchesRecovered(name,{...a.call,revision:"changed"},a.reply(),audit),"review_revision_mismatch"),false);
 assert.equal(audited(audit=>a.c.matchesRecovered(name,a.call,a.reply({text:"No guardes"}),audit),"review_declined"),false);
 assert.equal(audited(audit=>a.c.matchesRecovered(name,a.call,a.reply(),audit),undefined),true);
 assert.equal(pendingVoiceConfirmation(name,a.call),true);
 a.next();a.c.ask(name,args,question);a.next();
 assert.equal(audited(audit=>a.c.matchesRecovered(name,a.call,a.reply(),audit),undefined),true,"relectura válida");
 assert.equal(audited(audit=>a.c.matchesRecovered(name,a.call,a.reply({final:false}),audit),"review_final_missing"),false);
});
test("validación 3 identifica la revisión, permiso y turno, y mantiene las mismas decisiones",()=>{
 const a=setup();a.next();
 const order=(over,call,reason)=>audited(audit=>a.c.orderFor(name,call??a.call,a.reply(over),audit),reason);
 assert.equal(order({},null,undefined).id,a.q.confirmationId);
 assert.equal(order({final:false},null,"review_final_missing"),undefined);
 assert.equal(order({text:"¿La guardas?"},null,"review_reply_question"),undefined);
 assert.equal(order({text:"No, no guardes"},null,"review_declined"),undefined);
 assert.equal(order({}, {...a.call,confirmationId:"different"},"review_confirmation_wrong"),undefined);
 assert.equal(order({}, {...a.call,reviewId:"another"},"review_id_mismatch"),undefined);
 assert.equal(order({}, {...a.call,revision:"another"},"review_revision_mismatch"),undefined);
 assert.equal(audited(audit=>a.c.bindReview({...args,revision:"another"},audit),"review_revision_mismatch"),undefined);
 assert.equal(audited(audit=>a.c.bindReview({...args,patientId:undefined},audit),"review_patient_missing"),undefined);
 assert.equal(a.c.bindReview(args),a.q.confirmationId,"permiso omitido solo para propuesta idéntica");
 a.next();assert.equal(order({},null,"review_turn_after"),undefined);
 a.move();assert.equal(order({},null,"review_scope_changed"),undefined);
});
test("un permiso vencido se distingue del permiso no disponible; no cambia la excepción de orden explícita",()=>{
 const a=setup({now:Date.now()-VOICE_CONFIRM_TTL_MS-1});a.next();
 assert.equal(audited(audit=>a.c.bindReview(args,audit),"review_permission_expired"),undefined);
 assert.equal(audited(audit=>a.c.orderFor(name,a.call,a.reply({text:"Sí"}),audit),"review_permission_expired"),undefined);
 assert.equal(a.c.orderFor(name,a.call,a.reply()).expired,true);
 a.c.revoke();assert.equal(audited(audit=>a.c.bindReview(args,audit),"review_offer_missing"),undefined);
});
test("las tres validaciones envían solo etiquetas cerradas; el monitor conserva la causa antes del resumen",async()=>{
 const {reportReviewGate,reviewGateReasons}=await import("../lib/niza-review-gates.ts");
 const {ClinicalMonitor}=await import("../lib/niza-operation-client.ts");
 const {validOperation,operationStages}=await import("../lib/niza-operations.ts");
 const events=[]; const monitor=new ClinicalMonitor(e=>events.push(e));
 for(const gate of ["review_gate_late","review_gate_recovered","review_gate_order"]){
  for(const reason of Object.keys(reviewGateReasons)){
   const call=monitor.begin(name,"hands",performance.now(),()=>[],args.patientId,args);
   reportReviewGate(call.step.bind(call),gate,reason,true,false);
   call.step("confirmation_mismatch","blocked");call.finish({blocked:true,saved:false,message:"private-fixture-message"});
   const row=events.at(-1);assert.equal(row.result,"blocked");assert.equal(row.signal,reason);assert.ok(validOperation(row));
   assert.ok(operationStages[reason]);assert.equal(row.points.find(p=>p.stage===gate).code,"blocked");
   assert.equal(row.points.find(p=>p.stage==="review_input_final").code,"ok");
  }
 }
 assert.doesNotMatch(JSON.stringify(events),/701234|private-fixture|confirmationId|reviewId|"revision":/);
 const row=events.at(-1);assert.equal(validOperation({...row,points:[{stage:"private-fixture",code:"blocked",ms:0}]}),false);
 assert.equal(validOperation({...row,points:[{stage:"review_gate_order",code:"blocked",ms:0,text:"private-fixture"}]}),false);
 const call=monitor.begin(name,"hands",performance.now(),()=>[],args.patientId,args);
 reportReviewGate(call.step.bind(call),"review_gate_order",undefined,true,false);call.step("write","ok");call.step("post_read","ok");
 call.finish({saved:true,verified:true});assert.equal(events.at(-1).result,"verified");assert.equal(events.at(-1).signal,"none");
});
test("las tres rutas del panel registran la condición ANTES del mensaje genérico",()=>{
 const source=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 for(const gate of ["review_gate_late","review_gate_recovered","review_gate_order"]){
   const index=source.indexOf(`reportGate("${gate}",`);assert.ok(index>=0,gate);
 }
 assert.match(source,/reportGate\("review_gate_late",[^;]+;\s*observe\(decision===/);
 assert.match(source,/reportGate\("review_gate_recovered",recoveryRejected\?recoveredReason[\s\S]{0,650}observe\("confirmation_mismatch"/);
 assert.match(source,/reportGate\("review_gate_order",denied\?[\s\S]{0,500}observe\(denied\?/);
});
