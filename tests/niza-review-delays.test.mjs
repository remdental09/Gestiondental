import test from "node:test";
import assert from "node:assert/strict";
import {LiveDictationBridge} from "../lib/live-dictation-bridge.ts";
import {checkReread,chartReviewState,readReviewSnapshot,reviewBlock} from "../lib/live-review-revision.ts";
import {cause} from "../lib/niza-operations.ts";
import {reviewFinalWaitMs} from "../lib/niza-transcript-recovery.ts";
for(const delay of [6000,10000,15000])test("Relectura protegida de "+delay+" ms",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]});
 assert.ok(reviewFinalWaitMs>delay);
 for(const [change,expected] of Object.entries({stable:undefined,patient:"review_reader_session",cancel:"review_commit_turn",revision:"review_revision_mismatch",other:"review_read_patient",chart:"review_read_chart",history:"review_read_history",allergies:"review_read_allergies"})){
  const b=new LiveDictationBridge(),writes=[],points=[];
  let current=101,allowed=true,revision="v1";
  const plan=()=>({ready:!writes.length,found:true,revision,reviewId:"r"});
  const row={id:101,history:"",allergies:""};
  const fresh={patients:[row],toothStatuses:{101:{}}};
  const request={patientId:101,reviewId:"r",revision,isCurrent:()=>current===101,canCommit:()=>allowed,audit:(stage,code)=>points.push({stage,code})};
  b.register({patientId:101,plan,save:async req=>{
    await new Promise(resolve=>setTimeout(resolve,delay));
    const reason=checkReread(req,plan(),101,fresh,chartReviewState({}),"","");
    if(reason)return reviewBlock(req,reason,"");
    writes.push(req.patientId);return {saved:true,verified:true};
  }});
  const first=b.saveReview(request);
  assert.equal((await b.saveReview({...request,audit:undefined})).reason,"review_reader_busy");
  t.mock.timers.tick(delay-1);assert.deepEqual(writes,[]);
  if(change==="patient")current=102;
  if(change==="cancel")allowed=false;
  if(change==="revision")revision="v2";
  if(change==="other")row.id=102;
  if(change==="chart")fresh.toothStatuses[101]={teeth:{1:"x"}};
  if(change==="history"||change==="allergies")row[change]="x";
  t.mock.timers.tick(1);const result=await first;
  if(expected)assert.equal(cause("blocked",[...points,{stage:"write",code:"blocked"}]),expected);
  else {assert.equal(result.verified,true);assert.equal((await b.saveReview(request)).saved,false);}
  assert.deepEqual(writes,expected?[]:[101]);
 }
});
test("Solo reintentar GET por transporte y con autorización vigente",async()=>{
 for(const [error,active,retry] of [[new TypeError(),true,true],[new Error(),true,false],[new TypeError(),false,false]]){
  let reads=0;
  const pending=readReviewSnapshot(async()=>{if(!reads++)throw error;return 1},()=>active);
  if(retry)assert.equal(await pending,1);else await assert.rejects(pending);
  assert.equal(reads,retry?2:1);
 }
});
test("Reabrir la misma ficha no habilita al revisor anterior para escribir",async()=>{
 const bridge=new LiveDictationBridge();
 let release,writes=0;
 const wait=new Promise(r=>{release=r});
 const handler={patientId:101,plan:()=>({ready:true,reviewId:"r",revision:"v1"}),save:async request=>{
  await wait;if(request.isCurrent())writes++;return {saved:!!writes};
 }};
 bridge.register(handler);
 const pending=bridge.saveReview({patientId:101,reviewId:"r",revision:"v1",isCurrent:()=>true});
 bridge.register({...handler});release();
 assert.equal((await pending).saved,false);assert.equal(writes,0);
});
