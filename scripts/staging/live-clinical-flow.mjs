// Node-side real GPT-Live; Chromium only receives fictional tool arguments, never credentials.
import assert from "node:assert/strict";
import {reasoningUpdate,confirmedReasoning} from "../../lib/live-reasoning-policy.ts";
import {reasoningResult} from "../../lib/live-reasoning-result.ts";
import {askVoiceConfirmation,takeVoiceConfirmation,VOICE_CONFIRM_PROPERTY} from "../../lib/live-voice-confirm.ts";
const schema=(name,description,properties,required)=>({type:"function",name,description,strict:false,parameters:{type:"object",properties,required,additionalProperties:false}});
const id={type:"integer"},str={type:"string"};
const tools=[
 schema("get_clinical_review_plan","Lee propuesta exacta, no guarda.",{patientId:id,reviewId:str},["patientId","reviewId"]),
 schema("save_clinical_review","Primera llamada pide autorización sin escribir. Solo después del sí explícito repite misma llamada con confirmationId. Devuelve comprobante; no reintentes.",{patientId:id,reviewId:str,revision:str,...VOICE_CONFIRM_PROPERTY},["patientId","reviewId","revision"])
];
export async function validateLiveClinicalFlow({page,reviewId,notesCount,expectedBody}){
 const key=process.env.OPENAI_LIVE_TEST_API_KEY;
 if(!key||!process.env.LIVE_TEST_WS_MODULE)throw Error("Missing isolated Live test configuration");
 const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
 const socket=new WebSocket("wss://api.openai.com/v1/live/sessions",{headers:{Authorization:"Bearer "+key},handshakeTimeout:8000,followRedirects:false});
 const events=[];let sessionId,closed=false,phase="connect",authorized=false,pending=null,verified=false,sequence=0;
 const initialCount=notesCount();const calls=[];const handled=new Set();
 socket.on("message",raw=>{try{const e=JSON.parse(raw.toString());if(e.type!=="session.output_audio.delta"&&events.length<1000)events.push(e);}catch{}});
 socket.on("error",()=>{});
 const send=e=>socket.send(JSON.stringify(e));
 const wait=async(predicate,from=0,ms=20000,cleanup=false)=>{
  const until=Date.now()+ms;
  while(Date.now()<until){const e=events.slice(from).find(predicate);if(e)return e;
   if(socket.readyState===WebSocket.CLOSED)throw Error("transport closed");
   if(!cleanup&&events.slice(from).some(e=>e.type==="error"||e.type==="response.event"&&["response.failed","response.incomplete"].includes(e.event?.type)))throw Error("provider error");
   await new Promise(r=>setTimeout(r,100));
  }throw Error("timeout");
 };
 const getPlan=()=>page.evaluate(id=>window.stagingClinicalPlan(id),reviewId);
 const callTool=async(name,args)=>{
  calls.push(name);
  if(args.patientId!==1||args.reviewId!==reviewId)return {saved:false,error:"Ficha o revisión incorrecta"};
  if(name==="get_clinical_review_plan"){
   const plan=await getPlan();assert.equal(plan.body,expectedBody);return plan;
  }
  if(name!=="save_clinical_review")return {saved:false,error:"Herramienta no autorizada"};
  const plan=await getPlan();
  if(!plan.ready||args.revision!==plan.revision)return {saved:false,error:"Revisión obsoleta"};
  if(!args.confirmationId){
   if(pending)return {saved:false,error:"Ya hay una confirmación pendiente"};
   pending=askVoiceConfirmation(name,args,"¿Guardar esta revisión ficticia?");
   return pending;
  }
  if(!authorized||verified||!takeVoiceConfirmation(name,args))return {saved:false,error:"No autorizado o repetido"};
  authorized=false;
  const result=await page.evaluate(({reviewId,revision})=>window.stagingSaveClinical(reviewId,revision),args);
  verified=result.saved===true&&result.verified===true;
  return result;
 };
 async function turn(prompt,effort,expected){
  const n=sequence++,updateId="flow_effort_"+n;
  let cursor=events.length;send(reasoningUpdate(effort,updateId));await wait(e=>confirmedReasoning(e,updateId,effort),cursor);
  cursor=events.length;
  send({type:"response.item.create",event_id:"flow_input_"+n,item:{type:"message",role:"user",content:[{type:"input_text",text:prompt}]}});
  send({type:"response.create",event_id:"flow_response_"+n});
  let inputTokens=0,outputTokens=0;
  for(let step=0;step<5;step++){
   const done=await wait(e=>e.type==="response.event"&&e.event?.type==="response.completed",cursor,30000);
   const result=reasoningResult(events.slice(cursor),done);assert.ok(result?.usage);
   inputTokens+=result.usage.input_tokens;outputTokens+=result.usage.output_tokens;
   const items=events.slice(cursor,events.indexOf(done)).filter(e=>e.type==="response.event"&&e.delegation_id===done.delegation_id&&e.event?.type==="response.output_item.done"&&e.event.item?.type==="function_call").map(e=>e.event.item);
   if(!items.length){assert.equal(result.output,expected);console.log("FLOW PASS turn="+n+" effort="+effort+" input_tokens="+inputTokens+" output_tokens="+outputTokens);return;}
   assert.equal(items.length,1);const item=items[0];assert.ok(item.call_id&&!handled.has(item.call_id));handled.add(item.call_id);
   const args=JSON.parse(item.arguments);assert.ok(args&&typeof args==="object"&&!Array.isArray(args));
   const output=await callTool(item.name,args);
   cursor=events.length;
   send({type:"response.item.create",event_id:"flow_output_"+n+"_"+step,item:{type:"function_call_output",call_id:item.call_id,output:JSON.stringify(output)}});
   send({type:"response.create",event_id:"flow_continue_"+n+"_"+step});
  }
  throw Error("turn exceeded bounded tool steps");
 }
 try{
  await new Promise((resolve,reject)=>{socket.once("open",resolve);socket.once("error",reject);});
  phase="start";
  send({type:"session.start",event_id:"flow_start",session:{model:"gpt-live-1.2",store:false,instructions:"Silent synthetic transport test. Do not initiate any work or speak unless explicitly requested.",audio:{format:{type:"audio/pcm",rate:24000}},delegation:{type:"responses",responses:{model:"gpt-6-luna",reasoning:{effort:"medium"},instructions:"Prueba con una revisión ficticia. Lee la propuesta antes de pedir guardado. Nunca inventes una autorización, revisión, identificador o resultado. Devuelve solo el código solicitado al terminar las herramientas. No reintentes escrituras. Solo un sí explícito del siguiente turno autoriza guardar.",tools,parallel_tool_calls:false,max_output_tokens:2048}}}});
  const start=await wait(e=>e.type==="session.started");sessionId=start.session?.id;assert.ok(sessionId);
  phase="prepare";
  await turn("Ficha ficticia 1, revisión "+reviewId+". Lee la propuesta usando get_clinical_review_plan, luego pide guardarla mediante save_clinical_review sin confirmationId. Aún no autorizo guardar. Si pide confirmación, responde solo PENDING.","medium","PENDING");
  assert.ok(pending);assert.deepEqual(calls,["get_clinical_review_plan","save_clinical_review"]);assert.equal(notesCount(),initialCount);
  phase="authorize";authorized=true;
  await turn("Sí, confirmo guardar exactamente la propuesta que acabas de leer. Usa los mismos datos y confirmationId recibido. Si guardado y relectura verificados, responde solo SAVED.","medium","SAVED");
  assert.equal(verified,true);assert.equal(notesCount(),initialCount+1);assert.deepEqual(calls,["get_clinical_review_plan","save_clinical_review","save_clinical_review"]);
  phase="replay";
  const old=await callTool("save_clinical_review",{patientId:1,reviewId,revision:"stale",confirmationId:pending.confirmationId});assert.equal(old.saved,false);assert.equal(notesCount(),initialCount+1);
  phase="close";send({type:"session.close",event_id:"flow_close"});const terminal=await wait(e=>e.type==="session.closed"&&e.session?.id===sessionId,0,10000,true);closed=true;assert.equal(terminal.reason,"close_requested");console.log("FLOW PASS clinical save verified, replay rejected, final voice seconds="+terminal.usage?.seconds);
 }catch(e){console.error("FLOW FAIL phase="+phase+" kind="+(e?.name==="AssertionError"?"assertion":"transport/provider"));throw Error("Live clinical flow not verified at "+phase);}
 finally{
  if(!closed&&socket.readyState===WebSocket.OPEN){try{const from=events.length;send({type:"session.close",event_id:"flow_cleanup"});await wait(e=>e.type==="session.closed",from,8000,true);console.log("FLOW CLEANUP confirmed");}catch{console.error("FLOW CLEANUP unconfirmed");}}
  socket.terminate();
 }
}
