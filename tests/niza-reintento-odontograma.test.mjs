import test from "node:test";
import assert from "node:assert/strict";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
import {outputAwaitsAnswer} from "../lib/live-idle.ts";
import {closeDispatch} from "../lib/niza-dispatch.ts";
import {InterruptedEffects,TurnEffects} from "../lib/niza-execution.ts";
import {chartWriteFailure} from "../lib/niza-review-chart.ts";

// Segunda pregunta de scripts/test-niza-evolucion-dos-pasos-browser.mjs.
const name="mark_teeth";
const args={patientId:42,changes:[]};
const question="¿Marco en el odontograma: pieza 1.6, corona de zirconio?";
function confirm(){
  const {confirmationId}=askVoiceConfirmation(name,args,question);
  const confirmed={...args,confirmationId};
  assert.equal(takeVoiceConfirmation(name,confirmed),true);
  return confirmed;
}

test("fallar antes de escribir deja repetir las mismas piezas con una nueva confirmación",()=>{
  const ledger=new TurnEffects();
  const original=confirm();
  const claim=ledger.reserve(1,name,original,args.patientId);
  const result=chartWriteFailure(false,()=>true);
  assert.equal(result.retry,true);
  const receipt=closeDispatch(JSON.stringify({...result,nextQuestion:question}),args.patientId,claim,{name,args:original});
  assert.equal(outputAwaitsAnswer(receipt),true);
  assert.equal(takeVoiceConfirmation(name,original),false);
  const retry=confirm();
  assert.notEqual(retry.confirmationId,original.confirmationId);
  assert.equal(typeof ledger.reserve(2,name,retry,args.patientId).finish,"function");
});

test("después de intentar persistir, ni un relevo de sesión ni una cancelación permiten duplicar la escritura",()=>{
  for(const active of [true,false]){
    const interrupted=new InterruptedEffects();
    const ledger=new TurnEffects(interrupted);
    const original=confirm();
    const claim=ledger.reserve(1,name,original,args.patientId);
    const result=chartWriteFailure(true,()=>active);
    assert.equal(result.verificationFailed,true);
    assert.equal(result.retry,undefined);
    closeDispatch(JSON.stringify(result),args.patientId,claim,{name,args:original});
    const next=new TurnEffects(interrupted);
    assert.equal(next.reserve(2,name,confirm(),args.patientId).reason,"same_turn_retry");
  }
});

test("la orden retirada durante la lectura no se vuelve a ofrecer",()=>{
  const result=chartWriteFailure(false,()=>false);
  assert.equal(result.cancelled,true);
  assert.equal(result.executed,false);
  assert.equal(result.retry,undefined);
  assert.equal(outputAwaitsAnswer(JSON.stringify(result)),false);
});
