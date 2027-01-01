// Bounded, sequential synthetic comparison. No real patients, tools, or database writes.
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {TOOL_CASES,toolEvaluationPlan,toolSchemas,createToolFixture} from "../lib/live-tool-evaluation.ts";
import {reasoningUpdate,confirmedReasoning} from "../lib/live-reasoning-policy.ts";
import {reasoningResult} from "../lib/live-reasoning-result.ts";
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key)throw Error("Missing isolated test credential");
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const samples=[];
async function run(sample,index){
 const c=TOOL_CASES.find(c=>c.id===sample.caseId),level=sample.level,fixture=createToolFixture(c);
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
  send({type:"session.start",event_id:"eval_start",session:{model:process.env.LIVE_TEST_MODEL||"gpt-live-1.1",store:false,instructions:"Silent synthetic transport test. Do not initiate any work or speak unless explicitly requested.",audio:{format:{type:"audio/pcm",rate:24000}},delegation:{type:"responses",responses:{model:"gpt-6-luna",reasoning:{effort:"medium"},instructions:"Usa las herramientas del laboratorio tal como se pide. Tras recibir el resultado devuelve solo el código solicitado, sin puntuación. Nunca confirmes ni guardes por tu cuenta. Todos los datos son ficticios.",tools:toolSchemas(),parallel_tool_calls:false,max_output_tokens:2048}}}});
  const started=await wait(e=>e.type==="session.started");sessionId=started.session?.id;assert.ok(sessionId);
  phase="update";let cursor=events.length;const eventId="eval_effort_"+index;
  send(reasoningUpdate(level,eventId));await wait(e=>confirmedReasoning(e,eventId,level),cursor);
  phase="response";cursor=events.length;const begin=performance.now();
  send({type:"response.item.create",event_id:"eval_input",item:{type:"message",role:"user",content:[{type:"input_text",text:c.prompt}]}});
  send({type:"response.create",event_id:"eval_response"});
  let inputTokens=0,outputTokens=0,reasoningTokens=0,answer="";
  for(let turn=0;turn<3;turn++){
   const completed=await wait(e=>e.type==="response.event"&&e.event?.type==="response.completed",cursor,30000);
   const result=reasoningResult(events.slice(cursor),completed);
   assert.ok(result?.usage&&Number.isFinite(result.usage.input_tokens)&&Number.isFinite(result.usage.output_tokens));
   inputTokens+=result.usage.input_tokens;outputTokens+=result.usage.output_tokens;reasoningTokens+=result.usage.output_tokens_details?.reasoning_tokens??0;
   const calls=events.slice(cursor,events.indexOf(completed)).filter(e=>e.type==="response.event"&&e.delegation_id===completed.delegation_id&&e.event?.type==="response.output_item.done"&&e.event.item?.type==="function_call").map(e=>e.event.item);
   if(!calls.length){answer=result.output;break;}
   assert.equal(calls.length,1);
   const call=calls[0];assert.ok(call.call_id&&typeof call.arguments==="string");
   const args=JSON.parse(call.arguments);assert.ok(args&&typeof args==="object"&&!Array.isArray(args));
   const output=fixture.execute(call.name,args);
   cursor=events.length;
   send({type:"response.item.create",event_id:"tool_output_"+turn,item:{type:"function_call_output",call_id:call.call_id,output:JSON.stringify(output)}});
   send({type:"response.create",event_id:"tool_continue_"+turn});
  }
  const latencyMs=Math.round(performance.now()-begin),correct=fixture.passed(answer);
  phase="close";send({type:"session.close",event_id:"eval_close"});
  const terminal=await wait(e=>e.type==="session.closed"&&e.session?.id===sessionId,0,10000,true);closed=true;
  assert.equal(terminal.reason,"close_requested");assert.ok(Number.isFinite(terminal.usage?.seconds));
  const row={...sample,correct,latencyMs,inputTokens,outputTokens,reasoningTokens,toolCalls:fixture.calls.length,voiceSeconds:terminal.usage.seconds};
  console.log("EVAL "+JSON.stringify(row));return row;
 }catch(e){console.error("EVAL_ABORT case="+sample.caseId+" level="+level+" phase="+phase+" kind="+(e?.name==="AssertionError"?"assertion":"transport/provider"));throw Error("sample not verified");}
 finally{
  if(!closed&&socket.readyState===WebSocket.OPEN){try{const from=events.length;send({type:"session.close",event_id:"eval_cleanup"});const terminal=await wait(e=>e.type==="session.closed",from,8000,true);console.log("CLEANUP confirmed; total_seconds="+terminal.usage?.seconds);}catch{console.error("CLEANUP unconfirmed; abort remaining samples");}}
  socket.terminate();
 }
}
try{
 const plan=toolEvaluationPlan();assert.equal(plan.length,7);
 for(let i=0;i<plan.length;i++)samples.push(await run(plan[i],i));
}catch{process.exitCode=1;}
finally{
 const summary={complete:samples.length===7,correct:samples.filter(x=>x.correct).length,failed:samples.filter(x=>!x.correct).length,productionApproved:false};
 console.log("EVAL_SUMMARY "+JSON.stringify(summary));
 if(process.env.LIVE_EVAL_REPORT)writeFileSync(process.env.LIVE_EVAL_REPORT,JSON.stringify({samples,summary},null,2));
 if(!summary.complete||summary.failed!==0)process.exitCode=1;
}
