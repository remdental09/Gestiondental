import assert from "node:assert/strict";
import test from "node:test";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {decodeOrder,dispatchPlan,routeEvolutionCall} from "../lib/niza-dispatch.ts";
import {LiveDictationBridge} from "../lib/live-dictation-bridge.ts";
import {checkedAnnouncement,DictationAnnouncements} from "../lib/niza-receipts.ts";
import {EvolutionSaveConsent} from "../lib/live-evolution-consent.ts";
import {pendingReviewBlock} from "../lib/live-evolution-flow.ts";
import {reviewStatusOutput} from "../lib/live-review-receipt.ts";
import {evolutionSaveQuestion} from "../lib/live-evolution-guide.ts";
import {withReadyPlan} from "../lib/live-evolution-fast.ts";

// 30-dic-2026 08:22:15, iPhone manos libres. Tiempos relativos del Centro de Diagnóstico.
// La captura no contiene el relato ni los argumentos. Para el ensayo se usan valores ficticios.
const timeline={"events":[["partial",-12940],["backup_requested",-10968],["output_start",-10742],["provider_response",-10657],["output_start",-10502],["backup_completed",-8202],["output_start",-8201],["backup_lost",-6481],["rejected_event",-6481],["provider_response",-5114],["call_received",0],["call_partial",0],["queue_enter",1],["gate_partial",5],["gate_pass",5],["dispatch",5],["result",8]],"dropped":0,"model":"gpt-live-1.2"};
const old="append_clinical_evolution",primary="structure_clinical_evolution";
const transcript="Relato de prueba para la revisión";
const makeCall=args=>({type:"function_call",call_id:"ejemplo",name:old,arguments:JSON.stringify(args)});
const request={patientId:42,transcript,isCurrent:()=>true};
const failure={prepared:true,shown:true,saved:false,reviewId:"revision",handedToFicha:true,motorFailed:true,message:"Falló la corrección."};
test("08:22, la llamada parcial de respaldo termina en el motor primario antes de clasificar la orden",()=>{
  assert.ok(validCausalTimeline(timeline));
  const stages=new Map(timeline.events);
  assert.equal(stages.get("call_partial"),0);
  assert.equal(stages.get("result")-stages.get("dispatch"),3);
  const call=makeCall({patientId:42,fullName:"Alba Ejemplo",body:transcript,clinicalDate:"2026-12-29",clinicalTime:"08:00",
    confirmed:true,confirmationId:"vieja",approved:true,motorFailed:true,save:true,diagnoses:[{}],evolutionId:17});
  const routed=routeEvolutionCall(call);
  assert.equal(routed.name,primary);assert.equal(routed.call_id,call.call_id);
  assert.equal(routeEvolutionCall(routed),routed);
  const input=decodeOrder(routed.arguments);
  assert.deepEqual(input,{patientId:42,fullName:"Alba Ejemplo",transcript,clinicalDate:"2026-12-29",clinicalTime:"08:00",evolutionId:17});
  assert.equal(dispatchPlan(routed.name,input).policy.kind,"draft");
  assert.equal(dispatchPlan(routed.name,input).detached,false);
});
test("un texto contradictorio o roto nunca se completa por inferencia ni se autoriza",()=>{
  for(const item of [makeCall({body:"uno",transcript:"otro"}),makeCall({body:{}}),{name:old,arguments:"{"}]){
    assert.equal(decodeOrder(routeEvolutionCall(item).arguments).transcript,undefined);
  }
  const other={name:"save_clinical_review",arguments:"{}"};
  assert.equal(routeEvolutionCall(other),other);
});
test("esperar al revisor en las tres plataformas conserva el relato y exige una solicitud real",async()=>{
  const bridge=new LiveDictationBridge();
  let calls=0,accepts=0;
  const handler={patientId:42,isOpen:()=>false,prepare:async r=>{
    calls++;assert.equal(r.transcript,transcript);return failure;
  }};
  const result=await bridge.prepare({...request,waitForReviewer:true},async()=>{bridge.register(handler);});
  assert.equal(calls,1);assert.ok(!result.motorFailed&&!result.prepared);
  bridge.register({...handler,prepare:async r=>{r.onAccepted();r.onAccepted();return failure;}});
  const ok=await bridge.prepare({...request,onAccepted:()=>accepts++});
  assert.equal(accepts,1);assert.deepEqual(ok,failure);
  const plan={literalFallback:true,noteOnly:true,ready:true,reviewId:ok.reviewId};
  const question=evolutionSaveQuestion(plan);
  assert.match(question,/dictado literal.*sin corrección/);
  assert.match(evolutionSaveQuestion({...plan,addsToSession:"ayer"}),/Sumo el dictado literal/);
  assert.match(withReadyPlan(ok,plan,{question}).message,/literal/);
});
test("revisor ocupado, orden repetida y cambio de ficha no acreditan una avería",async()=>{
  const bridge=new LiveDictationBridge();
  let finish;
  const remove=bridge.register({patientId:42,isOpen:()=>false,prepare:async r=>{
    r.onAccepted();return new Promise(resolve=>{finish=resolve;});
  }});
  const pending=bridge.prepare(request);
  const repeated=await bridge.prepare(request);
  assert.ok(!repeated.motorFailed&&!repeated.prepared);
  remove();finish(failure);
  const stale=await pending;assert.ok(!stale.motorFailed&&!stale.prepared);
  const missing=await bridge.prepare(request);assert.ok(!missing.motorFailed&&!missing.prepared);
});
test("la respuesta y el aviso de voz distinguen una corrección fallida de una caída global y no heredan resultados",()=>{
  const guard=new DictationAnnouncements();
  const claim="No está disponible el motor de dictado clínico.";
  assert.match(guard.correction(1,claim),/No hay una falla confirmada/);
  assert.equal(guard.correction(1,"El motor de dictado está corrigiendo el relato."),undefined);
  assert.equal(guard.correction(1,"No está disponible el presupuesto."),undefined);
  for(const bad of [{reviewId:""},{saved:true},{uncertain:true},{handedToFicha:false},{blocked:true}]){
    const output=checkedAnnouncement(primary,JSON.stringify({...failure,...bad}),{});
    assert.equal(JSON.parse(output).motorFailed,undefined);
  }
  guard.observe(1,primary,checkedAnnouncement(primary,JSON.stringify(failure),{}));
  assert.match(guard.correction(1,"El motor de dictado no está disponible"),/Falló la corrección de este dictado/);
  assert.match(guard.correction(2,claim),/No hay una falla confirmada/);
  guard.observe(1,"open_patient_record","{}");assert.match(guard.correction(1,claim),/No hay una falla confirmada/);
});

test("sin respuesta conserva el relato sin ofrecer guardarlo y un sí anterior no vale para el texto literal",()=>{
  const status=reviewStatusOutput({stage:"correction_pending",saved:false,verified:false,reviewId:"r",message:"Pendiente"});
  assert.equal(status.prepared,false);assert.equal(status.transcriptPreserved,true);
  const pending={patientId:42,patientName:"Alba Ejemplo",reviewId:"r"};
  assert.doesNotMatch(pendingReviewBlock({...pending,correctionPending:true}).nextQuestion,/guardo/i);
  assert.match(pendingReviewBlock({...pending,literalFallback:true}).nextQuestion,/literal/);
  const consent=new EvolutionSaveConsent();
  const plan={reviewId:"r",body:transcript,noteOnly:true};
  consent.offer(plan,1);
  assert.equal(consent.matches({...plan,literalFallback:true}),false);
});
