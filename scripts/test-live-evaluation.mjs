// Bounded, sequential synthetic comparison. No real patients, tools, or database writes.
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {CASES,evaluationPlan,summarizeEvaluation} from "../lib/live-evaluation.ts";
import {reasoningUpdate,confirmedReasoning} from "../lib/live-reasoning-policy.ts";
import {reasoningResult} from "../lib/live-reasoning-result.ts";
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key)throw Error("Missing isolated test credential");
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const samples=[];
async function run(sample,index){
 const c=CASES.find(c=>c.id===sample.caseId),level=sample.level;
 const socket=new WebSocket("wss://api.openai.com/v1/live/sessions",{headers:{Authorization:"Bearer "+key},handshakeTimeout:8000,followRedirects:false});
 const events=[];let phase="connect",closed=false,sessionId=null;
 socket.on("message",raw=>{try{const e=JSON.parse(raw.toString());if(e.type==="session.output_audio.delta")return;if(events.length<500)events.push(e);}catch{}});
 socket.on("error",()=>{});
 const send=e=>socket.send(JSON.stringify(e));
 const wait=async(predicate,from=0,ms=15000,ignoreErrors=false)=>{
  const deadline=Date.now()+ms;
  while(Date.now()<deadline){
   const e=events.slice(from).find(predicate);if(e)return e;
   if(socket.readyState===WebSocket.CLOSED)throw Error("transport closed");
   if(!ignoreErrors&&events.slice(from).some(e=>e.type==="error"||e.type==="response.event"&&["response.failed","response.incomplete"].includes(e.event?.type)))throw Error("provider failure");
   await new Promise(r=>setTimeout(r,100));
  }throw Error("event timeout");
 };
 try{
  await new Promise((resolve,reject)=>{socket.once("open",resolve);socket.once("error",reject);});
  phase="start";
  send({type:"session.start",event_id:"eval_start",session:{model:process.env.LIVE_TEST_MODEL||"gpt-live-1.1",store:false,instructions:"Silent synthetic transport test. Do not initiate any work or speak unless explicitly requested.",audio:{format:{type:"audio/pcm",rate:24000}},delegation:{type:"responses",responses:{model:"gpt-6-luna",reasoning:{effort:"medium"},instructions:"Responde únicamente el código solicitado, sin puntuación. No uses herramientas. Todos los datos son ficticios.",parallel_tool_calls:false,max_output_tokens:2048}}}});
  const started=await wait(e=>e.type==="session.started");sessionId=started.session?.id;assert.ok(sessionId);
  phase="update";let cursor=events.length;const eventId="eval_effort_"+index;
  send(reasoningUpdate(level,eventId));await wait(e=>confirmedReasoning(e,eventId,level),cursor);
  phase="response";cursor=events.length;const begin=performance.now();
  send({type:"response.item.create",event_id:"eval_input",item:{type:"message",role:"user",content:[{type:"input_text",text:c.prompt}]}});
  send({type:"response.create",event_id:"eval_response"});
  const completed=await wait(e=>e.type==="response.event"&&e.event?.type==="response.completed",cursor,30000);
  const latencyMs=Math.round(performance.now()-begin),result=reasoningResult(events.slice(cursor),completed);
  assert.ok(result?.usage&&Number.isFinite(result.usage.input_tokens)&&Number.isFinite(result.usage.output_tokens));
  const correct=result.output===c.expected;
  phase="close";send({type:"session.close",event_id:"eval_close"});
  const terminal=await wait(e=>e.type==="session.closed"&&e.session?.id===sessionId,0,10000,true);closed=true;
  assert.equal(terminal.reason,"close_requested");assert.ok(Number.isFinite(terminal.usage?.seconds));
  const row={...sample,correct,latencyMs,inputTokens:result.usage.input_tokens,outputTokens:result.usage.output_tokens,reasoningTokens:result.usage.output_tokens_details?.reasoning_tokens??null,voiceSeconds:terminal.usage.seconds};
  console.log("EVAL "+JSON.stringify(row));return row;
 }catch(e){console.error("EVAL_ABORT case="+sample.caseId+" level="+level+" phase="+phase+" kind="+(e?.name==="AssertionError"?"assertion":"transport/provider"));throw Error("sample not verified");}
 finally{
  if(!closed&&socket.readyState===WebSocket.OPEN){try{const from=events.length;send({type:"session.close",event_id:"eval_cleanup"});const terminal=await wait(e=>e.type==="session.closed",from,8000,true);console.log("CLEANUP confirmed; total_seconds="+terminal.usage?.seconds);}catch{console.error("CLEANUP unconfirmed; abort remaining samples");}}
  socket.terminate();
 }
}
try{
 const plan=evaluationPlan();assert.equal(plan.length,18);
 for(let i=0;i<plan.length;i++)samples.push(await run(plan[i],i));
}catch{process.exitCode=1;}
finally{
 const summary=summarizeEvaluation(samples);
 console.log("EVAL_SUMMARY "+JSON.stringify(summary));
 if(process.env.LIVE_EVAL_REPORT)writeFileSync(process.env.LIVE_EVAL_REPORT,JSON.stringify({samples,summary},null,2));
 if(!summary.complete||!summary.eligibleForFurtherReview)process.exitCode=1;
}
