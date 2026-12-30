import test from "node:test";
import assert from "node:assert/strict";
import {compatibleRecovery} from "../lib/niza-transcript-recovery.ts";
import {taskPath,resultPhase} from "../lib/niza-task.ts";
import * as amounts from "../lib/niza-budget-discretion.ts";

// 30-dic, 02:01–02:12, iOS, #1308. Cronología técnica sin contenido clínico.
const trace=[["make_budget","waiting",3679],["make_budget","ready",2959],["make_budget","verified",4124],
  ["intent_review","unsupported_claim",12175],["prepare_budget_email","waiting",4401],
  ["send_budget_email","waiting",2],["send_budget_email","mail_sent",3864],["remove_agenda_block","verified",5122]];
test("02:04–02:08 · composición, revisión y correo pasan por el registro central",()=>{
  for(const path of ["/api/presupuesto/borradores","/api/presupuesto/enviar"])assert.ok(taskPath(path),path);
  assert.equal(taskPath("/api/presupuesto/pdf"),false);
  assert.equal(trace.filter(x=>x[1]==="mail_sent").length,1);
});
test("02:08:22 · una propuesta lista no acredita el envío ni una respuesta contradictoria el guardado",()=>{
  assert.notEqual(resultPhase(200,{prepared:true,saved:false}),"verified");
  for(const v of [{pending:true},{failed:true},{ok:false},{done:false},{inProgress:true},{cancelled:true}])
    assert.notEqual(resultPhase(200,{...v,verified:true}),"verified");
});
test("recupera cortes del vocabulario de la tarea sin completar una cifra, una identidad ni un sí",()=>{
  for(const [part,full] of [["Agrega al presupue","Agrega al presupuesto"],["Niza, guárda","Niza, guárdalo"],["por 85 mil","por 85.000 pesos"],["presupuesto de ochenta y cinco mil","presupuesto de 85000"]])
    assert.ok(compatibleRecovery(part,full),part);
  for(const [part,full] of [["No guard","Guárdalo"],["Sí","No, sí"],["S","Sí"],["85","85000"],["presupuesto 12","presupuesto 123"],["para Luis","para Luisa"],["por 85 mil","por 80 mil"],["guarda","no guarda"]])
    assert.equal(compatibleRecovery(part,full),false,part);
});
test("una cifra ausente del parcial se conserva como propuesta, nunca como permiso de guardar",()=>{
  const price=amounts.priceDecision;
  assert.equal(price("85 mil","agrega al presupuesto",false),"proposed");
  assert.equal(price("85 mil","",false),"proposed");
  assert.equal(price("85 mil","por 85 mil",true),"confirmed");
  assert.equal(price("85 mil","por 85 mil y control por 20 mil",true,["85 mil","20 mil"]),"confirmed");
  for(const [text,final] of [["por 85 mil o 90 mil",true],["sin valor",false],["por 90 mil",false],["por 85 mil, mejor 90 mil",false],["no, espera",false],["agrega al presupuesto",true],["por 85 mil, detente",true]])
    assert.equal(price("85 mil",text,final),"conflict",text);
});

import {BudgetAnnouncements,checkedAnnouncement,matchesMailReceipt} from "../lib/niza-receipts.ts";
test("el guardado no acredita el envío y el recibo no se hereda en el turno siguiente",()=>{
  const guard=new BudgetAnnouncements();
  guard.begin(1,"Guarda el presupuesto y envíalo");
  const saved=JSON.stringify({ok:true,saved:true,verified:true,patientId:2,budgetId:12,draftId:"draft"});
  guard.observe(1,"make_budget",saved,{patientId:2});
  assert.match(guard.reply(1,"Guardé y envié el presupuesto."),/Falta comprobar el envío/);
  const proof={to:"destino@example.test",from:"origen@example.test",issuedAt:new Date().toISOString(),digest:"a".repeat(64)};
  const ack={ok:true,...proof,receiptId:crypto.randomUUID()};
  assert.ok(matchesMailReceipt(ack,proof));
  for(const key of Object.keys(proof))assert.equal(matchesMailReceipt({...ack,[key]:"otro"},proof),false);
  const sent=JSON.stringify({sent:true,budgetId:12,receiptVerified:true,receiptId:ack.receiptId});
  assert.equal(JSON.parse(checkedAnnouncement("send_budget_email",sent,{budgetId:13})).uncertain,true);
  guard.observe(1,"send_budget_email",sent,{budgetId:12});
  assert.equal(guard.reply(1,"Envié el presupuesto."),"Envié el presupuesto.");
  guard.begin(2,"Envía el presupuesto");
  guard.observe(1,"send_budget_email",sent,{budgetId:12});
  assert.match(guard.reply(2,"Enviado."),/Falta comprobar/);
  assert.equal(guard.reply(2,"No lo he enviado."),"No lo he enviado.");
});
