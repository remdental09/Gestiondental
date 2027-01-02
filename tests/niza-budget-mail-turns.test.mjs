import test from "node:test";
import assert from "node:assert/strict";
import { LiveInputTurns } from "../lib/live-transcript-turn.ts";
import { draftViewRoute } from "../lib/niza-draft-view-route.ts";
import { isBudgetSaveRequest, isActiveBudgetSaveRequest } from "../lib/niza-budget-presentation.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { runTask } from "../app/niza-task-server.ts";
import { liveTaskId, draftPath, mailPath } from "../lib/niza-task.ts";
import { BudgetMailHandoff, nestedBudgetMailCall, nextBudgetMail } from "../lib/niza-budget-coordinator.ts";
import { VoiceConfirmationTurns } from "../lib/niza-coordination.ts";
import { ReviewReply } from "../lib/niza-review-acceptance.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { NizaBudgetMail } from "../lib/niza-budget-mail.ts";

const ids={patientId:8,budgetId:21},receipt={...ids,draftId:"test",ok:true,saved:true,verified:true};
const name="send_budget_email",question="¿Envío el presupuesto número 21 al correo de prueba?";
const combined="Exacto, ahí sí. Bien, perfecto, guárdalo y envíalo.";

test("la orden compuesta con asentimientos previos prepara el envío del folio guardado",()=>{
  for(const order of [combined,"Perfecto, guárdalo y mándalo","Ahí sí bien perfecto guardalo y envialo","Niza, bien, guarda el presupuesto y envíaselo al correo del paciente"]){
    assert.equal(isBudgetSaveRequest(order),true,order);
    assert.deepEqual(nextBudgetMail(order,receipt,8),ids,order);
  }
  assert.equal(isActiveBudgetSaveRequest(combined),true);
  const handoff=new BudgetMailHandoff(),ctx={turn:2,scope:3,pause:1,patient:8};
  handoff.remember("save_budget_draft",receipt,ids,ctx);
  assert.deepEqual(handoff.route("list_patient_budgets",{},combined,ctx),ids);
  assert.equal(handoff.route("list_patient_budgets",{},combined,ctx),"stop");
});

test("asentir, preguntar o cambiar la instrucción no autoriza otra acción",()=>{
  for(const order of ["Exacto, ahí sí, perfecto","Si guárdalo y envíalo","Perfecto, si guarda el presupuesto y envíalo","Ahí sí, ¿guárdalo y envíalo?","No, guárdalo y envíalo","Bien, no lo guardes y envíalo"]){
    assert.equal(isBudgetSaveRequest(order),false,order);
    assert.equal(nextBudgetMail(order,receipt,8),undefined,order);
  }
  for(const order of ["Bien, guárdalo y no lo envíes","Guárdalo y envíalo a otra persona","Guárdalo y envíalo después","Guárdalo y envíalo por WhatsApp","Guárdalo y envíalo al correo de otra paciente","Perfecto, guárdalo"])
    assert.equal(nextBudgetMail(order,receipt,8),undefined,order);
  for(const change of [{saved:false},{verified:false},{failed:true},{error:"sin comprobar"},{ok:false},{uncertain:true},{blocked:true},{partial:true},{pending:true},{sent:true},{patientId:9},{budgetId:0},{needsVoiceConfirmation:true}])
    assert.equal(nextBudgetMail(combined,{...receipt,...change},8),undefined);
});

function proposal(){
  const clock={turn:1,scope:3},c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>clock.turn,()=>clock.scope);
  const args={...ids,reviewId:"rev"};
  const {confirmationId}=c.ask(name,args,question);
  return {clock,c,args,confirmationId};
}

test("el destino omitido requiere la pregunta entregada en la misma ficha y su permiso exacto",()=>{
  const {clock,c,args,confirmationId}=proposal(),expected={...args,confirmationId};
  assert.equal(c.pendingBudgetMail({confirmationId},8),undefined);
  c.askedFor(confirmationId,name,args,8);
  assert.equal(c.reviewForNextVoice(1,8),confirmationId);
  for(const partial of [{confirmationId},{confirmationId,budgetId:21},{confirmationId,reviewId:"rev"},{confirmationId,patientId:8},ids,args])
    assert.deepEqual(c.pendingBudgetMail(partial,8),expected);
  for(const bad of [{},{budgetId:21},{reviewId:"rev"},{confirmationId,budgetId:null},{confirmationId,patientId:9},{confirmationId,budgetId:22},{confirmationId,reviewId:"other"},{...args,confirmationId:"other"},{...expected,to:"other@example.test"},{...expected,answer:"sí"}])
    assert.equal(c.pendingBudgetMail(bad,8),undefined);
  assert.equal(c.pendingBudgetMail(expected,undefined),undefined);
  assert.equal(c.pendingBudgetMail(expected,9),undefined);
  clock.scope++;
  assert.equal(c.pendingBudgetMail(expected,8),undefined);
  c.revoke();
});

test("no repetir la pregunta ante llamadas anticipadas ni reutilizarla tras revocación",()=>{
  const {clock,c,args,confirmationId}=proposal();
  const reply=new ReviewReply();
  reply.offered(confirmationId,clock.turn,question,name);
  reply.hear(clock.turn,"Sí");
  assert.equal(reply.problem(confirmationId),"review_turn_same");
  assert.equal(c.clarifyBudgetMail(confirmationId),false);
  clock.turn++;
  reply.hear(clock.turn,"¿Cuál?");
  assert.equal(reply.agreed(confirmationId),false);
  assert.equal(c.clarifyBudgetMail(confirmationId),true);
  assert.equal(c.clarifyBudgetMail(confirmationId),false);
  assert.equal(c.ask(name,args,question).alreadyAsked,true);
  const other=c.ask(name,{...args,reviewId:"next"},question);
  assert.notEqual(other.confirmationId,confirmationId);
  assert.equal(c.pendingBudgetMail({...args,confirmationId},8),undefined);
  c.revoke();
  assert.equal(c.pendingBudgetMail(ids,8),undefined);
});

test("preparación y respuesta del turno siguiente conducen como máximo a un envío verificado",async()=>{
  for(const words of ["Sí","No","Sí, pero espera","¿A qué correo?","Sí, a otro correo","", "Sí, cancela"]){
    let count=0,turn=1;
    const mail=new NizaBudgetMail(),reply=new ReviewReply(),c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>3);
    const request=async(url,init)=>{
      assert.equal(url,"/api/presupuesto/enviar");
      const body=JSON.parse(init.body);
      if(body.op==="prepare")return Response.json({...ids,prepared:true,mode:"detailed",
        proof:{digest:"a".repeat(64),issuedAt:new Date().toISOString()},
        preview:{to:"destino@example.test",from:"origen@example.test"}});
      count++;
      return Response.json({ok:true,...body.confirmation,receiptId:crypto.randomUUID()});
    };
    const deps={...ids,central:true,scope:"local",mode:"detailed",active:()=>true,request};
    const target=nextBudgetMail(combined,receipt,8);
    const {reviewId}=await mail.run("prepare_budget_email",target,false,deps);
    const args={...target,reviewId};
    const {question}=await mail.run(name,args,false,deps);
    const {confirmationId}=c.ask(name,args,question);
    c.askedFor(confirmationId,name,args,8);
    reply.offered(confirmationId,turn,question,name);
    const early=c.pendingBudgetMail(ids,8);
    reply.hear(turn,"Sí");
    assert.equal(reply.agreed(early.confirmationId),false);
    assert.equal(count,0);
    turn++;
    reply.hear(turn,words);
    const repeat=c.ask(name,args,question);
    reply.offered(repeat.confirmationId,turn,question,name);
    reply.grant(confirmationId);
    if(reply.stands(confirmationId)){
      const exact=c.pendingBudgetMail({confirmationId},8);
      assert.equal(takeVoiceConfirmation(name,exact),true);
      assert.equal((await mail.run(name,exact,true,deps)).receiptVerified,true);
      assert.equal(c.pendingBudgetMail(ids,8),undefined);
      assert.equal(takeVoiceConfirmation(name,exact),false);
    }
    assert.equal(count,words==="Sí"?1:0,words);
    c.revoke();
  }
});

test("D1 reserva el guardado y la preparación anidada por separado y bloquea sus reintentos",async()=>{
  const sql=new DatabaseSync(":memory:");
  const session="session",call="voice_call",scope={actor:"actor",space:"clinic",role:"dentista"};
  const save={op:"save",patientId:ids.patientId,draftId:"test"};
  const prepare={op:"prepare",...ids,mode:"detailed"};
  const init={method:"POST",body:JSON.stringify(prepare)};
  const key=await nestedBudgetMailCall("save_budget_draft",call,mailPath,init);
  assert.ok(key&&key!==call);
  assert.equal(await nestedBudgetMailCall("make_budget",call,mailPath,init),key);
  assert.notEqual(await nestedBudgetMailCall("save_budget_draft","other",mailPath,init),key);
  for(const name of ["send_budget_email","prepare_budget_email","get_budget_draft"])
    assert.equal(nestedBudgetMailCall(name,call,mailPath,init),undefined);
  for(const body of [{...prepare,confirmation:{}},{...prepare,resolveReceipt:"test"},save])
    assert.equal(nestedBudgetMailCall("make_budget",call,mailPath,{...init,body:JSON.stringify(body)}),undefined);
  try{
    sql.exec(readFileSync(new URL("../drizzle/0090_niza_tasks.sql",import.meta.url),"utf8"));
    sql.exec("CREATE TABLE live_session_guard(owner_id,session_id,state,lease_until,hard_until)");
    sql.prepare("INSERT INTO live_session_guard VALUES(?,?,'active',50000,50000)").run(scope.actor,session);
    sql.prepare("INSERT INTO niza_task_sessions VALUES(?,?,?,?,1)").run(session,scope.actor,scope.space,scope.role);
    const db={prepare(query){return {bind(...params){
      const stmt=sql.prepare(query);
      return {run:async()=>({meta:stmt.run(...params)}),first:async()=>stmt.get(...params)};
    }}}};
    const actions=[];
    const deps={db,scope,now:()=>100,run:async req=>{
      const {op}=await req.json();
      actions.push(op);
      return Response.json(op==="save"?receipt:{prepared:true,...ids,sent:false});
    }};
    const run=async(action,path,body)=>runTask(new Request("https://example.test"+path,{method:"POST",headers:{
      origin:"https://example.test","content-type":"application/json","x-niza-task":await liveTaskId(session,action),
      "x-niza-session":session,"x-niza-call":action},body:JSON.stringify(body)}),deps);
    assert.equal((await run(call,draftPath,save)).status,200);
    assert.equal((await run(call,mailPath,prepare)).status,409);
    assert.equal((await run(key,mailPath,prepare)).status,200);
    assert.equal((await run(key,mailPath,prepare)).status,409);
    assert.equal((await run(call,draftPath,save)).status,409);
    assert.deepEqual(actions,["save","prepare"]);
  }finally{sql.close()}
});

test("una cortesía posterior no rehabilita un sí anterior a la pregunta",()=>{
  const input=new LiveInputTurns(),reply=new ReviewReply();
  input.read({type:"session.input_transcript.delta",item_id:"order",delta:"Guarda el presupuesto",start_ms:300,end_ms:700});
  input.asked();
  reply.offered("q",1,question,name);
  input.read({type:"session.output_transcript.delta",delta:question,start_ms:800,end_ms:1200});
  input.read({type:"session.input_transcript.delta",item_id:"stale",delta:"Sí",start_ms:100,end_ms:200});
  reply.hear(2,"Sí");
  assert.equal(input.replyInWindow(),false);
  input.read({type:"session.input_transcript.delta",item_id:"new",delta:"Hola",start_ms:1500,end_ms:1800});
  reply.hear(3,"Hola");
  assert.equal(input.replyInWindow(),true);
  assert.equal(reply.budgetMailAt("q",3),false);
  reply.hear(4,"Sí");
  assert.equal(reply.budgetMailAt("q",4),true);
  reply.grant("q");
  reply.hear(5,"Gracias");
  assert.equal(reply.stands("q"),true);
  reply.hear(6,"No lo envíes");
  assert.equal(reply.stands("q"),false);
});

test("una ficha distinta y la agenda pierden el borrador anterior incluso ante un resultado tardío",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  const reset=panel.slice(panel.indexOf("if(handoffPatient.current!==screen?.patientId)"),panel.indexOf("const panelMounted="));
  for(const ref of ["budgetDraftPatientRef","budgetDraftIdRef","lastBudgetPatientRef","budgetSaveReceiptRef"])
    assert.ok(reset.includes(ref+".current=null"),ref);
  assert.match(reset,/handoffScope.current\+\+/);
  assert.match(panel,/const sameDraftContext=\(\)=>current\(\)&&originScope===handoffScope.current&&patientAtCall===screenRef.current\?\.patientId/);
  assert.match(panel,/if\(sameDraftContext\(\)&&turnIsCurrent\(\)&&result\.ok===true[^{}]+\{\s*budgetDraftPatientRef.current=result.patientId;\s*budgetDraftIdRef.current=result.draftId;/);
  assert.match(panel,/spokenList\?\.scope===originScope&&originScope===handoffScope.current/);
  const show=(screen,owner,draft)=>draftViewRoute("show_budget_draft","{}","Muéstramelo",screen,owner,draft);
  assert.ok(show(8,8,"a"));
  assert.equal(show(9,8,"a"),undefined);
  assert.equal(show(undefined,null,null),undefined);
});

test("el sí entre la creación y la entrega de la pregunta no autoriza y una relectura no mueve la frontera",()=>{
  const {clock,c,args,confirmationId}=proposal(),exact={...args,confirmationId};
  clock.turn++;
  assert.equal(c.budgetMailProblem(exact,8),"review_order_binding");
  c.askedFor(confirmationId,name,args,8);
  assert.equal(c.budgetMailProblem(exact,8),"review_turn_same");
  clock.turn++;
  c.askedFor(confirmationId,name,args,8);
  assert.equal(c.budgetMailProblem(exact,8),undefined);
  assert.equal(c.budgetMailProblem(exact,9),"review_order_binding");
  c.revoke();
});
