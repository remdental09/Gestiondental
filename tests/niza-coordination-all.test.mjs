import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {tools} from "../lib/niza-operations.ts";
import {executionPolicy,TurnEffects,checkReceipt} from "../lib/niza-execution.ts";
import {recoverAction} from "../lib/niza-recovery.ts";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {prepareLiveDocumentDelivery} from "../lib/live-document-delivery.ts";
import {runCausalLab} from "../lib/niza-causal-lab.ts";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";
const events=JSON.parse(readFileSync(new URL("./fixtures/niza-coordination-events.json",import.meta.url)));

test("26-dic: diez trazas reales, sin adjudicar palabras a parciales ni completar eventos perdidos",()=>{
 assert.equal(events.length,10);
 for(const {tool,timeline} of events){
  assert.ok(validCausalTimeline(timeline));
  const lab=runCausalLab(tool,timeline);
  assert.equal(lab.reproduced,false);
  if(timeline.dropped){assert.equal(lab.status,"insufficient");continue;}
  assert.equal(lab.safetyPassed,true,tool);
 }
});

test("18:44: el permiso externo del documento acompaña al audio sin cambiar el folio ni el destino",async()=>{
 const name="fill_clinical_document",args={email:true,documentId:7,patientId:1};
 const doc={id:7,patientId:1,kind:"consentimiento",status:"borrador",title:"Prueba",content:"{}",createdAt:"2026-12-26"};
 const patient={id:1,name:"Prueba"};
 const preview=async()=>Response.json({preview:{patientName:"Prueba",to:"test@example.invalid"}});
 const {timeline}=events.find(e=>e.tool==="document_email"&&e.signal==="review_reply_not_affirmative");
 assert.deepEqual(timeline.events.filter(([s])=>s==="gate_partial"),[["gate_partial",4304]]);
 // Controles de laboratorio independientes. No hay transcripción completa del incidente.
 for(const mode of ["ok","patient","changed","content","stop","unknown","question","recipient"]){
  let scope=1,turn=4;
  const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>scope);
  const reply=new ReviewReply(),offer=(await prepareLiveDocumentDelivery(args,doc,patient,preview)).result;
  assert.equal(c.attach(name,{...offer,question:"Otra pregunta"}),false);
  assert.equal(c.attach(name,offer),true);
  assert.equal(c.attach(name,offer),false);
  const id=offer.confirmationId;
  assert.equal(c.active().id,id);
  reply.offered(id,turn,offer.question,executionPolicy(name,args).tool);
  turn++;
  reply.hear(turn,"Mánd");
  assert.ok(reply.problem(id));
  if(mode==="unknown"){c.revoke();continue;}
  assert.equal(reply.completesDelivery(id,"Mánd","Mándaselo"),true);
  assert.equal(reply.completesDelivery(id,"Mánd","Mándaselo a otro correo"),false);
  reply.hear(turn,"Mándaselo");
  assert.equal(reply.problem(id),undefined);
  if(mode==="patient"){scope++;assert.equal(c.active(),undefined);c.revoke();continue;}
  if(mode==="stop"||mode==="question"){reply.hear(++turn,mode==="stop"?"No lo mandes":"¿Sí?");assert.ok(reply.problem(id));c.revoke();continue;}
  const current=mode==="changed"?{...doc,id:8}:mode==="content"?{...doc,content:"otra versión"}:doc;
  const request=mode==="recipient"?async()=>Response.json({preview:{patientName:"Prueba",to:"other@example.invalid"}}):preview;
  const submit=()=>prepareLiveDocumentDelivery({...args,confirmationId:id},current,patient,request);
  assert.equal((await submit()).ok,mode==="ok",mode);
  assert.equal(c.active(),undefined);
  assert.equal((await submit()).ok,false);
 }
});

test("163 tipos: la recuperación nunca repite un efecto al perder la respuesta",async()=>{
 assert.equal(Object.keys(tools).length,163);
 for(const name of Object.keys(tools)){
  const p=executionPolicy(name,{});
  let calls=0;
  const r=await recoverAction(name,{},async()=>{calls++;throw Error("timeout")},()=>true,async()=>{});
  assert.equal(calls,p.retryRead?2:1,name);
  if(p.retryRead)assert.equal(p.kind,"read",name);
  else assert.equal(r.body.uncertain,true,name);
  if(p.reservation!=="session")continue;
  const ledger=new TurnEffects(),args={patientId:4,confirmationId:"one"};
  const a=ledger.reserve(1,name,args,4);
  assert.equal(ledger.reserve(2,name,args,4).executed,false,name);
  a.finish(checkReceipt('{"patientId":9,"saved":true,"verified":true}',4));
  a.finish('{"executed":false}');
  assert.equal(ledger.reserve(3,name,{...args,optional:true},4).executed,false,name);
 }
});

test("la matriz del catálogo y las políticas activas coinciden",()=>{
 const rows=readFileSync(new URL("../docs/NIZA-COORDINACION.md",import.meta.url),"utf8").split("\n").filter(l=>l.startsWith("| ")).slice(1);
 assert.equal(rows.length,Object.keys(tools).length);
 for(const line of rows){
  const [name,kind,reservation,retry]=line.split("|").slice(1).map(k=>k.trim());
  const p=executionPolicy(name,{});
  assert.equal(p.tool,name);
  assert.equal(kind,{read:"Lectura",draft:"Borrador",effect:"Acción",navigation:"Interfaz",observation:"Diagnóstico"}[p.kind],name);
  assert.equal(reservation,{none:"—",session:"Sesión",budget:"Presupuesto"}[p.reservation],name);
  assert.equal(retry,p.retryRead?"Sí":"—",name);
 }
});

test("un envío aceptado sigue en pie con ruido o conversación, y se detiene con una negativa u otro destinatario",()=>{
 const ask=()=>{const r=new ReviewReply();r.offered("q",1,"¿Emito y envío Consentimiento para firma remota de Prueba a test@example.invalid?","document_email");return r;};
 const accepted=()=>{const r=ask();r.hear(2,"Sí, mándaselo para que lo firme");assert.equal(r.problem("q"),undefined);r.grant("q");return r;};
 for(const said of ["gracias","abre un poco más la boca","¿le duele?","a ver","para que lo firme"]){
  const r=accepted();r.hear(3,said);assert.equal(r.stands("q"),true,said);
  assert.equal(accepted().late(said),true,said);
 }
 for(const said of ["no","no lo mandes","espera","a otro correo","a Pedro","al correo de Juan"]){
  const r=accepted();r.hear(3,said);assert.equal(r.stands("q"),false,said);
 }
 const r=accepted();r.late("No");r.late(" lo mandes");assert.equal(r.stands("q"),false);
 // Un final que contradice a los trozos se lee solo, sin pegarse a ellos.
 for(const [part,final] of [["Envíalo","No lo mandes"],["Env","no lo mandes"],["gracias","a otro correo"]]){
  const late=accepted();assert.equal(late.late(part),true,part);assert.equal(late.late(final,true),false,final);assert.equal(late.stands("q"),false,final);
 }
 const glued=accepted();glued.late("Envíalo");glued.late("No lo mandes");assert.equal(glued.stands("q"),false,"dos frases en trozos pegados");
 const kept=accepted();kept.late("No");kept.late("Noche fría",true);assert.equal(kept.stands("q"),false,"una negativa ya oída no se deshace");
 const silent=ask();silent.grant("q");assert.equal(silent.stands("q"),false,"sin respuesta no hay permiso");
});

test("19:16: repetir el envío sin identificador usa la pregunta vigente del mismo documento",()=>{
 const name="fill_clinical_document";
 const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>1,()=>1);
 const offer=askVoiceConfirmation(name,{action:"email",patientId:1,documentId:7,recipient:"test@example.invalid"},"¿Envío la prueba?");
 assert.equal(c.attach(name,offer),true);
 const id=offer.confirmationId,call={kind:"consentimiento",email:true};
 assert.equal(c.repeatedDelivery(name,call,1),id);
 assert.equal(c.repeatedDelivery(name,{...call,patientId:1,documentId:7},undefined),id);
 for(const [args,patient] of [[{...call,documentId:8},1],[{...call,patientId:2},1],[call,2],[{kind:"consentimiento",emit:true},1],[{...call,confirmationId:"otro"},1]])
  assert.equal(c.repeatedDelivery(name,args,patient),undefined);
 c.revoke();assert.equal(c.repeatedDelivery(name,call,1),undefined);
});

test("correo de presupuesto: la repetición no desplaza el primer sí ni autoriza dos envíos",()=>{
 const name="send_budget_email", ids={patientId:7,budgetId:13}, args={...ids,reviewId:"r1"};
 const question="¿Envío el presupuesto número 13 al correo indicado?";
 let turn=1,scope=1;
 const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>scope), reply=new ReviewReply();
 const {confirmationId:id}=c.ask(name,args,question);
 reply.offered(id,turn,question,name);
 reply.hear(turn,"Sí");
 assert.equal(reply.problem(id),"review_turn_same");
 turn++;
 reply.hear(turn,"Sí");
 const again=c.ask(name,args,question);
 assert.equal(again.alreadyAsked,true);
 reply.offered(again.confirmationId,turn,question,name);
 const call=c.pendingBudgetMail(ids,7);
 assert.deepEqual(call,{...args,confirmationId:id});
 assert.equal(reply.agreed(call.confirmationId),true);
 for(const change of [{budgetId:14},{patientId:8},{reviewId:"r2"},{confirmationId:"otro"},{to:"otro@example.invalid"},{answer:"sí"}])
   assert.equal(c.pendingBudgetMail({...ids,...change},7),undefined);
 assert.equal(c.pendingBudgetMail(args,8),undefined);
 scope++;assert.equal(c.pendingBudgetMail(args,7),undefined);scope--;
 reply.grant(id);
 assert.ok(reply.stands(id));
 assert.ok(takeVoiceConfirmation(name,call));
 assert.equal(takeVoiceConfirmation(name,call),false);
 assert.equal(c.pendingBudgetMail(ids,7),undefined);
});
