import test from "node:test";
import assert from "node:assert/strict";
import { VoiceConfirmationTurns, exactPromptAnswer, repeatProposal, writtenProposal } from "../lib/niza-coordination.ts";
import { ReviewReply } from "../lib/niza-review-acceptance.ts";
import { askVoiceConfirmation, mobileVoiceQuestions, VOICE_CONFIRM_TTL_MS, voiceActionKey,
  pendingVoiceConfirmation, takeVoiceConfirmation, voiceDialogOutcome, withVoiceDialogs } from "../lib/live-voice-confirm.ts";
import { NizaClinicOperations } from "../lib/live-clinic-operations.ts";

const manager="manage_clinic_operations";
const prepare={action:"prepare",operation:"tariff_custom_create",fields:{specialty:"operatoria",items:[{name:"Prueba",price:20000}]}};
const apply={action:"apply",reviewId:"r1"};
const question="¿Creo en Operatoria «Prueba» por $20.000?";
const next={turn:8,scope:2,fresh:false,stale:false,final:true,text:"Sí, créala"};

function open(name=manager,args=apply,made=prepare,ask=question){
  let turn=7,scope=2;
  const c=new VoiceConfirmationTurns(mobileVoiceQuestions(()=>turn),()=>turn,()=>scope);
  const {confirmationId:id}=c.ask(name,args,ask);
  const deliver=patient=>c.askedFor(id,name,made,patient);
  return {c,id,deliver,next(){turn++;},leave(){scope++;},call:{...args,confirmationId:id}};
}

test("34e4e0ad simulado · voz recuperada, propuesta del gestor, apply con datos redundantes y una única alta verificada",async()=>{
  let writes=0,items=[];
  const ops=new NizaClinicOperations(async(path,options)=>{
    assert.equal(path,"/api/aranceles/custom");
    if(options.method==="GET")return Response.json({items});
    assert.equal(options.method,"POST");
    writes++;
    items=[{id:4,specialty:"operatoria",name:"Prueba",price:20000}];
    return Response.json({created:1,skipped:0,items});
  });
  const plan=await ops.run(prepare,()=>true);
  assert.ok(plan.reviewId,plan.error);
  const args={action:"apply",reviewId:plan.reviewId};
  const s=open(manager,args,prepare,plan.question);
  assert.equal(s.c.reviewForNextVoice(7),undefined,"todavía no entregada");
  s.deliver();
  assert.equal(s.c.reviewForNextVoice(7),s.id,"el arranque del micrófono no agrega otro turno");
  assert.equal(s.c.matchesRecovered(manager,s.call,{...next,turn:7}),false);
  s.next();
  assert.equal(s.c.reviewForNextVoice(7),undefined);
  const reply=new ReviewReply();
  reply.offered(s.id,7,plan.question,manager);
  reply.hear(8,next.text);
  assert.equal(reply.agreed(s.id),true,plan.question);
  for(const fields of [{},prepare.fields]){
    const repeated={...s.call,operation:prepare.operation,fields};
    const normalized=ops.confirmationArgs(repeated);
    assert.deepEqual(normalized,s.call);
    assert.equal(s.c.matchesRecovered(manager,normalized,next),true);
  }
  for(const extra of [{operation:"tariff_custom_delete"},{fields:{specialty:"operatoria",items:[{name:"Prueba",price:21000}]}}]){
    const altered=ops.confirmationArgs({...s.call,...extra});
    assert.equal(s.c.matchesRecovered(manager,altered,next),false);
  }
  assert.equal(writes,0);
  assert.ok(takeVoiceConfirmation(manager,s.call));
  assert.equal(takeVoiceConfirmation(manager,s.call),false);
  const saved=await ops.run(args,()=>true,true);
  assert.equal(saved.verified,true,saved.error);
  assert.equal(writes,1);
  assert.equal(s.c.matchesRecovered(manager,s.call,next),false);
});

test("respuesta posterior para toda pregunta entregada, solo misma ficha y sesión",()=>{
  for(const name of ["delete_reminder","save_periodontal_exam","register_budget_payment","fill_clinical_document","create_appointment","send_budget_email"]){
    const args={patientId:70,revision:"v1"};
    const s=open(name,args,args,"¿Confirmas?");
    s.deliver(70);
    assert.equal(s.c.reviewForNextVoice(7,70),s.id,name);
    assert.equal(s.c.reviewForNextVoice(7,71),undefined);
    assert.equal(s.c.reviewForNextVoice(6,70),undefined);
    s.next();
    assert.equal(s.c.matchesRecovered(name,s.call,{...next,text:"Sí"}),true,name);
    s.leave();
    assert.equal(s.c.matchesRecovered(name,s.call,{...next,text:"Sí"}),false);
    s.c.revoke();
  }
});

test("no equipara otra respuesta, datos, operación o pregunta con la autorización",()=>{
  const s=open();
  s.deliver();
  s.next();
  const fail=(args,reply,expected)=>{
    const reasons=[];
    assert.equal(s.c.matchesRecovered(manager,args,reply,r=>reasons.push(r)),false);
    assert.deepEqual(reasons,[expected]);
  };
  fail(s.call,{...next,turn:9},"review_turn_after");
  fail(s.call,{...next,turn:7},"review_turn_same");
  fail(s.call,{...next,final:false},"review_final_missing");
  fail(s.call,{...next,fresh:true},"review_fresh_input");
  fail(s.call,{...next,stale:true},"review_provider_stale");
  fail(s.call,{...next,scope:3},"review_scope_changed");
  fail(s.call,{...next,text:"¿Sí?"},"review_reply_question");
  fail(s.call,{...next,text:"No"},"review_declined");
  fail({...s.call,reviewId:"r2"},next,"review_id_mismatch");
  fail({...s.call,confirmationId:"otro"},next,"review_confirmation_wrong");
  fail({...s.call,answer:"Sí"},next,"review_model_answer");
  assert.equal(s.c.matchesRecovered("remove_agenda_block",s.call,next),false);
  for(const text of ["", "Espera","sí, pero no envíes","dale, mejor mañana","sí, pero créala con otro precio","sí, otra especialidad","sí, a 25000","creativo","elimínala","gracias"]){
    assert.equal(s.c.matchesRecovered(manager,s.call,{...next,text}),false,text);
  }
  assert.ok(pendingVoiceConfirmation(manager,s.call),"validar no consume");
  s.c.revoke();
});

test("chat y voz · reponer solo el ID omitido del mismo apply o la misma orden íntegra",()=>{
  const s=open();
  s.deliver(70);
  s.next();
  const o={name:manager,id:s.id,turn:7,scope:2,patient:70,question,args:apply,origin:voiceActionKey(manager,prepare)};
  const valid={...next,patient:70};
  for(const text of ["Sí, créala","Dale, Niza","Sí, claro, hazlo","confirmo"]){
    const accepted=writtenProposal(o,s.id,{...valid,text});
    assert.equal(accepted,o,text);
    for(const args of [apply,prepare,{...prepare,confirmationId:s.id}]){
      assert.deepEqual(repeatProposal(manager,args,accepted),s.call);
      assert.deepEqual(s.c.repeatedOrder(manager,args,70),s.call);
    }
  }
  for(const changed of [{...prepare,fields:{...prepare.fields,items:[]}},{...prepare,operation:"tariff_custom_delete"},
      {...prepare,confirmationId:"otro"},{...apply,reviewId:"r2"},{...apply,answer:"Sí"},{...apply,fields:{price:0}}]){
    assert.equal(repeatProposal(manager,changed,o),undefined);
    assert.equal(s.c.repeatedOrder(manager,changed,70),undefined);
  }
  for(const patch of [{turn:7},{turn:9},{patient:71},{scope:3},{text:"No"},{text:"Sí, espera"},{text:"Sí, pero a 30.000"},{text:"Bien, mañana"},{text:"¿Sí?"},{text:"Gracias"}])
    assert.equal(writtenProposal(o,s.id,{...valid,...patch},true),undefined,JSON.stringify(patch));
  assert.equal(writtenProposal(o,"otro",valid),undefined);
  s.c.revoke();
  assert.equal(writtenProposal(o,s.id,valid),undefined);
  assert.equal(repeatProposal(manager,prepare,o),undefined);
});

test("no se omite una respuesta anidada dentro de los datos confirmados ni se resucita una pregunta vencida",()=>{
  const data={id:3,fields:{entries:[{answer:"A"}]}};
  const name="update_form";
  const offer=askVoiceConfirmation(name,data,"¿Confirmas?");
  const args={...data,confirmationId:offer.confirmationId};
  assert.equal(pendingVoiceConfirmation(name,args),true);
  assert.equal(pendingVoiceConfirmation(name,{...args,fields:{entries:[{answer:"B"}]}}),false);
  const old=askVoiceConfirmation(manager,apply,question,Date.now()-VOICE_CONFIRM_TTL_MS);
  const o={id:old.confirmationId,name:manager,turn:7,scope:2,args:apply,question};
  assert.equal(writtenProposal(o,o.id,next),undefined);
  assert.equal(repeatProposal(manager,apply,o),undefined);
});

test("answer solo sirve para el texto pedido por un prompt de la aplicación, nunca como confirmación",async()=>{
  const typed={...next,text:"Documento de prueba"};
  for(const name of [manager,"fill_clinical_document","register_budget_payment","send_budget_email","save_budget_draft","press_button"]){
    const s=open(name,{id:3},{id:3},"¿Confirmas?");
    const forged={...s.call,answer:"Sí"};
    assert.equal(exactPromptAnswer(undefined,name,forged,s.c.active(),{...next,text:"Sí"}),false,name);
    assert.equal(exactPromptAnswer("otro",name,forged,s.c.active(),{...next,text:"Sí"}),false,name);
    s.c.revoke();
  }
  const s=open("press_button",{id:3},{id:3},"Motivo del rechazo");
  const args={...s.call,answer:typed.text};
  const check=(call,reply)=>exactPromptAnswer(s.id,"press_button",call,s.c.active(),reply);
  assert.equal(check(args,typed),true);
  for(const changed of [{...args,answer:"Sí"},{...args,id:4},s.call,{...args,confirmationId:"otro"}])assert.equal(check(changed,typed),false);
  for(const changed of [{stale:true},{fresh:true},{final:false},{turn:9},{scope:3},{text:"No"}])
    assert.equal(check(args,{...typed,...changed}),false);
  const before=globalThis.window;
  try{
    globalThis.window={prompt(){},confirm(){},alert(){}};
    const ask=await withVoiceDialogs(false,async()=>window.prompt("Motivo del rechazo"));
    assert.ok(voiceDialogOutcome(ask.dialogs).prompt);
    const changed=await withVoiceDialogs(true,async()=>window.confirm("¿Confirmas?"),typed.text);
    assert.equal(changed.result,false);
    assert.equal(voiceDialogOutcome(changed.dialogs).prompt,undefined);
  }finally{
    if(before===undefined)delete globalThis.window;else globalThis.window=before;
    s.c.revoke();
  }
});

test("chat a voz · el descarte nunca reconstruye un permiso desde la selección restante",()=>{
  const name="discard_budget_draft";
  const exact={patientId:70,draftIds:["a"]};
  for(const order of [exact,{patientId:70,draftIds:["a","b"]}]){
    const s=open(name,exact,order,"¿Descarto el borrador A?");
    s.deliver(70);s.next();
    const offer={name,id:s.id,args:exact,origin:voiceActionKey(name,order)};
    assert.equal(s.c.repeatedOrder(name,exact,70),undefined);
    assert.equal(repeatProposal(name,exact,offer),undefined);
    assert.equal(takeVoiceConfirmation(name,exact),false);
    assert.ok(takeVoiceConfirmation(name,s.call));
    assert.equal(takeVoiceConfirmation(name,s.call),false);
  }
});
