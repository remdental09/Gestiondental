import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {isBudgetEmailRequest,isBudgetEmailControl,prepareBudgetEmailOffer} from "../lib/live-budget-delivery.ts";

test("reconoce envío de presupuesto por correo sin confundir vistas u otros canales",()=>{
  for(const text of ["Niza, envíale el presupuesto al correo del paciente","Envía el presupuesto sin valores por correo","¿Puedes mandar la cotización por email?","Envíalo al correo","Mándalo"])assert.equal(isBudgetEmailRequest(text,true),true,text);
  for(const text of ["Muéstrame el presupuesto","No envíes el presupuesto","Envíalo por WhatsApp","Cómo enviar un presupuesto","Muéstrame el presupuesto para enviar después","Envía la receta por correo"])assert.equal(isBudgetEmailRequest(text,true),false,text);
  assert.equal(isBudgetEmailRequest("Mándalo",false),false);
  assert.equal(isBudgetEmailControl("Enviar al correo del paciente"),true);
  assert.equal(isBudgetEmailControl("Enviar ahora"),false);
});

const ids={patientId:7,budgetId:13};
test("espera el PDF y ofrece una sola confirmación sin enviar",async()=>{
  const calls=[];let attempt=0, waits=0;
  const handler={...ids,run:async(name,args,approved)=>{
    calls.push({name,args,approved});
    if(name==="prepare_budget_email")return ++attempt<3?{pending:true}:{prepared:true,reviewId:"review",to:"test@example.test"};
    return {sent:false,question:"¿Envío el presupuesto al correo indicado?"};
  }};
  const result=await prepareBudgetEmailOffer({...ids,active:()=>true,getHandler:async()=>handler,pause:async()=>{waits++;}});
  assert.equal(result.kind,"ready");
  assert.deepEqual(result.args,{...ids,reviewId:"review"});
  assert.equal(waits,2);
  assert.deepEqual(calls.map(x=>x.name),["prepare_budget_email","prepare_budget_email","prepare_budget_email","send_budget_email"]);
  assert.ok(calls.every(x=>x.approved===false));
});

test("no ofrece ni repite ante envío incierto, ficha cambiada o destinatario inválido",async()=>{
  let calls=0;
  const handler={...ids,run:async()=>{calls++;return {pending:true,uncertain:true,sent:false,message:"Verificar envío"};}};
  const uncertain=await prepareBudgetEmailOffer({...ids,active:()=>true,getHandler:async()=>handler,pause:async()=>{throw Error("no reintentar");}});
  assert.equal(uncertain.kind,"result");assert.equal(calls,1);
  const changed=await prepareBudgetEmailOffer({...ids,active:()=>false,getHandler:async()=>{throw Error("ficha cerrada");}});
  assert.equal(changed.kind,"result");
  const wrong=await prepareBudgetEmailOffer({...ids,active:()=>true,getHandler:async()=>({...handler,budgetId:99})});
  assert.equal(wrong.kind,"result");assert.equal(calls,1);
  const invalid=await prepareBudgetEmailOffer({...ids,active:()=>true,getHandler:async()=>({...ids,run:async()=>({ok:false,sent:false,message:"Sin correo"})})});
  assert.equal(invalid.kind,"result");
});

test("la vista previa y el botón de correo están conectados al flujo con confirmación",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.match(panel,/item\.name==="preview_budget_pdf" && \(result\.shown===true \|\| result\.pending===true\)/);
  assert.match(panel,/result=await offerBudgetEmail\(patientId,budgetId\)/);
  assert.match(panel,/isBudgetEmailControl\(controlRef\.textContent\)/);
  assert.match(panel,/askVoiceConfirmation\("send_budget_email",offer\.args,offer\.question\)/);
});

test("la carga inicial del PDF se considera pendiente y los cambios sin guardar bloquean el envío",()=>{
  const dialog=readFileSync(new URL("../components/budget-print-dialog.tsx",import.meta.url),"utf8");
  assert.match(dialog,/if\(dirty\|\|formatError\)return/);
  assert.match(dialog,/const pending=!formatReady\|\|!pdfUrl\|\|loadedUrl!==pdfUrl\|\|!inSync/);
});
