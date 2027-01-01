import { VoiceConfirmationTurns } from "../lib/niza-coordination.ts";
import { ReviewReply } from "../lib/niza-review-acceptance.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { NizaBudgetMail } from "../lib/niza-budget-mail.ts";

import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
const digest = await budgetPdfDigest(new TextEncoder().encode("pdf"));
function fixture() {
  const calls = [];
  let active = true, sendFailure = false, proofValid = true;
  const request = async (url, options = {}) => {
    calls.push({url, options});
    if (url === "/api/presupuesto/pdf") return new Response("pdf", {
      headers: {"X-Budget-Issued-At": new Date().toISOString(), "X-Budget-Digest": proofValid ? digest : "a".repeat(64)},
    });
    if (url.startsWith("/api/presupuesto/enviar?")) return Response.json({preview:{to:"persona@example.test",from:"clinica@example.test"}});
    if (url === "/api/presupuesto/enviar") {
      if (sendFailure) throw Error("conexión interrumpida");
      return Response.json({ok:true,...JSON.parse(options.body).confirmation,receiptId:crypto.randomUUID()});
    }
    throw Error("Ruta inesperada");
  };
  const deps = {request, active:()=>active, scope:"scope-a", patientId:7, budgetId:13, mode:"detailed"};
  return {calls, deps, deactivate:()=>{active=false}, failSend:()=>{sendFailure=true}, invalidProof:()=>{proofValid=false}};
}

test("prepara sin abrir pantalla y envía una sola vez tras confirmación", async () => {
  const mail = new NizaBudgetMail(), f = fixture();
  const prepared = await mail.run("prepare_budget_email", {}, false, f.deps);
  assert.equal(prepared.prepared, true);
  assert.equal(prepared.sent, false);
  assert.equal(f.calls.length, 2);
  const args = {reviewId:prepared.reviewId};
  const question = await mail.run("send_budget_email", args, false, f.deps);
  assert.match(question.question, /¿Envío/);
  assert.equal(f.calls.length, 2);
  const sent = await mail.run("send_budget_email", args, true, f.deps);
  assert.equal(sent.sent, true);
  const body = JSON.parse(f.calls[2].options.body);
  assert.equal(body.confirmation.to, "persona@example.test");
  assert.equal(body.confirmation.digest, digest);
  assert.equal((await mail.run("send_budget_email", args, true, f.deps)).ok, false);
  assert.equal(f.calls.length, 3);
});

test("rechaza cambios de identidad y pruebas inválidas", async () => {
  const mail = new NizaBudgetMail(), f = fixture();
  const prepared = await mail.run("prepare_budget_email", {}, false, f.deps);
  for (const change of [{scope:"scope-b"},{patientId:8},{budgetId:14},{mode:"no-prices"}]) {
    assert.equal((await mail.run("send_budget_email", {reviewId:prepared.reviewId}, true, {...f.deps,...change})).ok, false);
  }
  f.deactivate();
  assert.equal((await mail.run("send_budget_email", {reviewId:prepared.reviewId}, true, f.deps)).ok, false);
  const invalid = fixture(); invalid.invalidProof();
  assert.equal((await new NizaBudgetMail().run("prepare_budget_email", {}, false, invalid.deps)).ok, false);
  assert.equal(invalid.calls.length, 1);
});

test("una respuesta incierta impide otro envío automático", async () => {
  const mail = new NizaBudgetMail(), f = fixture();
  const prepared = await mail.run("prepare_budget_email", {}, false, f.deps);
  f.failSend();
  const result = await mail.run("send_budget_email", {reviewId:prepared.reviewId}, true, f.deps);
  assert.equal(result.uncertain, true);
  assert.equal((await mail.run("prepare_budget_email", {}, false, f.deps)).uncertain, true);
  assert.equal(f.calls.length, 3);
});

test("un destinatario correcto sin comprobante de ese PDF no acredita envío",async()=>{
 for(const patch of [{receiptId:null},{digest:'b'.repeat(64)},{from:'otro@example.test'},{uncertain:true},{issuedAt:'otro'}]){
  const m=new NizaBudgetMail(),{deps}=fixture();
  const prepared=await m.run("prepare_budget_email",{},false,deps);
  deps.request=async(_,opts)=>Response.json({ok:true,...JSON.parse(opts.body).confirmation,receiptId:crypto.randomUUID(),...patch});
  const r=await m.run("send_budget_email",{reviewId:prepared.reviewId},true,deps);
  assert.equal(r.sent,false);assert.equal(r.uncertain,true);
 }
});
test("recibo reutilizado acredita el anterior sin contar otro envío",async()=>{
 const m=new NizaBudgetMail(),{deps}=fixture();
 const prepared=await m.run("prepare_budget_email",{},false,deps);
 deps.request=async(_,opts)=>Response.json({ok:true,...JSON.parse(opts.body).confirmation,receiptId:crypto.randomUUID(),replayed:true});
 const r=await m.run("send_budget_email",{reviewId:prepared.reviewId},true,deps);
 assert.equal(r.previouslyVerified,true);assert.equal(r.sent,false);
});

test("correo por voz: un sí tras preparar basta, incluso si se repite la llamada antes de la transcripción",async()=>{
  for(const text of ["Sí","No","Sí, pero espera","",null]){
    const mail=new NizaBudgetMail(), f=fixture(), name="send_budget_email";
    const ids={patientId:7,budgetId:13};
    const {reviewId}=await mail.run("prepare_budget_email",ids,false,f.deps);
    const args={...ids,reviewId};
    let turn=1;
    const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>1), reply=new ReviewReply();
    const {question}=await mail.run(name,args,false,f.deps);
    const {confirmationId:id}=c.ask(name,args,question);
    reply.offered(id,turn,question,name);
    turn++;
    const retry=c.pendingBudgetMail(ids,7);
    const repeated=await mail.run(name,retry,false,f.deps);
    const again=c.ask(name,args,repeated.question);
    assert.ok(again.alreadyAsked);
    reply.offered(again.confirmationId,turn,again.question,name);
    reply.hear(turn,text??question);
    if(reply.agreed(id)){
      reply.grant(id);
      const result=await mail.run(name,retry,reply.stands(id)&&takeVoiceConfirmation(name,retry),f.deps);
      assert.equal(result.sent,true);
    }
    assert.equal(f.calls.filter(c=>c.url==="/api/presupuesto/enviar").length,text==="Sí"?1:0);
    c.revoke();
  }
});
