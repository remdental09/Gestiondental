import test from "node:test";
import assert from "node:assert/strict";
import {candidateReasoning,reasoningUpdate,confirmedReasoning} from "../lib/live-reasoning-policy.ts";
const base={kind:"read",single:true,identityVerified:true,ambiguous:false,pendingConfirmation:false,clinicalReview:false};
test("only simple identified read/navigation qualifies for low",()=>{
 assert.equal(candidateReasoning(base),"low");assert.equal(candidateReasoning({...base,kind:"navigate"}),"low");
 for(const patch of [{kind:"write"},{kind:"unknown"},{single:false},{identityVerified:false},{pendingConfirmation:true}])assert.equal(candidateReasoning({...base,...patch}),"medium");
});
test("ambiguity and clinical review override low even for a simple read",()=>{
 for(const patch of [{kind:"clinical"},{ambiguous:true},{clinicalReview:true}])assert.equal(candidateReasoning({...base,...patch}),"high");
});
test("reasoning update only changes effort; ack must match event and applied configuration",()=>{
 assert.deepEqual(reasoningUpdate("low","e1"),{type:"session.update",event_id:"e1",session:{delegation:{type:"responses",responses:{reasoning:{effort:"low"}}}}});
 const ack={type:"session.updated",client_event_id:"e1",session:{delegation:{responses:{reasoning:{effort:"low"}}}}};
 assert.equal(confirmedReasoning(ack,"e1","low"),true);assert.equal(confirmedReasoning(ack,"e2","low"),false);assert.equal(confirmedReasoning(ack,"e1","high"),false);
});
