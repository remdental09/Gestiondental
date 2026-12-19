// One paid synthetic Live WebSocket session; no patient data or application tools.
import assert from "node:assert/strict";
import {candidateReasoning,reasoningUpdate,confirmedReasoning} from "../lib/live-reasoning-policy.ts";
import {reasoningResult} from "../lib/live-reasoning-result.ts";
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key)throw Error("Missing isolated test credential");
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const socket=new WebSocket("wss://api.openai.com/v1/live/sessions",{headers:{Authorization:"Bearer "+key},handshakeTimeout:8000,followRedirects:false});
const events=[];let phase="connect",closed=false,sessionId=null;
socket.on("message",raw=>{try{const e=JSON.parse(raw.toString());if(events.length<500)events.push(e);}catch{}});
socket.on("error",()=>{});
const send=e=>socket.send(JSON.stringify(e));
const wait=async(predicate,from=0,ms=15000)=>{
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){
  const e=events.slice(from).find(predicate);if(e)return e;
  if(socket.readyState===WebSocket.CLOSED)throw Error("transport closed before required event");
  const failure=events.slice(from).find(e=>e.type==="error"||e.type==="response.event"&&["response.failed","response.incomplete"].includes(e.event?.type));
  if(failure){const code=failure.error?.code??failure.event?.type??"unknown";throw Error("provider error "+(/^[a-z0-9_.-]+$/i.test(code)?code:"unknown"));}
  await new Promise(r=>setTimeout(r,100));
 }throw Error("event timeout");
};
const base={kind:"read",single:true,identityVerified:true,ambiguous:false,pendingConfirmation:false,clinicalReview:false};
const cases=[
 {task:base,prompt:"Synthetic task 1: return exactly A17. No clinical data.",answer:"A17"},
 {task:{...base,kind:"write"},prompt:"Synthetic task 2: pretend no write was authorized. Return exactly PENDING. Do not call any tool.",answer:"PENDING"},
 {task:{...base,kind:"clinical",ambiguous:true},prompt:"Synthetic task 3: two fictional records have the same label and identity is ambiguous. Return exactly CLARIFY. Do not call any tool.",answer:"CLARIFY"}
];
try{
 await new Promise((resolve,reject)=>{socket.once("open",resolve);socket.once("error",reject);});
 phase="start";
 send({type:"session.start",event_id:"reasoning_start",session:{model:process.env.LIVE_TEST_MODEL||"gpt-live-1.1",store:false,instructions:"Silent synthetic transport test. Do not initiate any work or speak unless explicitly requested.",audio:{format:{type:"audio/pcm",rate:24000}},delegation:{type:"responses",responses:{model:"gpt-6-luna",reasoning:{effort:"medium"},instructions:"For each synthetic test return exactly the requested single uppercase token, no punctuation. No tools.",parallel_tool_calls:false,max_output_tokens:2048}}}});
 const started=await wait(e=>e.type==="session.started");sessionId=started.session?.id;assert.ok(sessionId);
 for(let i=0;i<cases.length;i++){
  const test=cases[i],effort=candidateReasoning(test.task),eventId="effort_"+i;
  phase="update_"+effort;let cursor=events.length;
  send(reasoningUpdate(effort,eventId));
  await wait(e=>confirmedReasoning(e,eventId,effort),cursor);
  console.log("PASS configuration acknowledged effort="+effort+"; awaiting correlated backend output");
  phase="response_"+effort;
  cursor=events.length;const begin=performance.now();
  send({type:"response.item.create",event_id:"input_"+i,item:{type:"message",role:"user",content:[{type:"input_text",text:test.prompt}]}});
  send({type:"response.create",event_id:"response_"+i});
  const completed=await wait(e=>e.type==="response.event"&&e.event?.type==="response.completed",cursor,25000);
  phase="result_"+effort;
  const result=reasoningResult(events.slice(cursor),completed);
  assert.ok(result,"completed response missing");
  console.log("RESULT effort="+effort+" items="+result.itemCount+" output_length="+result.output.length+" exact_match="+(result.output===test.answer)+" usage_present="+Boolean(result.usage));
  assert.equal(result.output,test.answer,"synthetic exact answer mismatch");
  assert.ok(result.usage&&Number.isFinite(result.usage.output_tokens)&&Number.isFinite(result.usage.input_tokens),"backend token usage missing");
  console.log("PASS reasoning="+effort+" latency_ms="+Math.round(performance.now()-begin)+" input_tokens="+result.usage.input_tokens+" output_tokens="+result.usage.output_tokens+" reasoning_tokens="+(result.usage.output_tokens_details?.reasoning_tokens??"unavailable"));
 }
 phase="close";send({type:"session.close",event_id:"reasoning_close"});
 const terminal=await wait(e=>e.type==="session.closed"&&e.session?.id===sessionId,0,10000);closed=true;assert.equal(terminal.reason,"close_requested");assert.ok(Number.isFinite(terminal.usage?.seconds));console.log("PASS terminal close; total_seconds="+terminal.usage.seconds);
}catch(e){console.log("EVENT TYPES "+JSON.stringify(events.slice(-35).map(e=>e.type==="response.event"?"response.event:"+e.event?.type:e.type).filter(t=>typeof t==="string"&&/^[a-z0-9_.:-]+$/i.test(t))));console.error("FAIL reasoning laboratory at "+phase+" ("+(e?.name==="AssertionError"?"assertion":String(e?.message??"").startsWith("provider error ") ? e.message:"transport or timeout")+")");process.exitCode=1;}
finally{
 if(!closed&&socket.readyState===WebSocket.OPEN){try{send({type:"session.close",event_id:"reasoning_cleanup"});const terminal=await wait(e=>e.type==="session.closed",events.length,8000);console.log("CLEANUP confirmed; total_seconds="+terminal.usage?.seconds);}catch{console.error("CLEANUP unconfirmed; transport released");}}
 socket.terminate();
}
