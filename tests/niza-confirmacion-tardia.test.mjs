import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveInputTurns, onSpeechStarted, onDelta, onDone } from "../lib/live-transcript-turn.ts";
import * as coordination from "../lib/niza-coordination.ts";
import { mobileVoiceQuestions, mobileClinicalStop, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { TurnEffects } from "../lib/niza-execution.ts";
import { outputAwaitsAnswer, silenceVerdict } from "../lib/live-idle.ts";

const event=(type,id)=>({type:"response.event",event:{type,response:{id},response_id:id}});
const args={patientId:101,reviewId:"fixture",revision:"r1"};
// Simula la cola del panel, no el proveedor de voz ni una ficha real.
function fixture({tool="save_clinical_review", inputArgs=args, late=true, partialBefore=false}={}){
 const input=new LiveInputTurns();
 let state={turn:0,fresh:false,final:false,text:""},scope=1;
 function feed(raw){
  const e=input.read(raw);
  if(!e)return;
  if(e.begin||e.message.type==="input_audio_buffer.speech_started")state=onSpeechStarted(state);
  if(e.message.type==="session.input_transcript.delta")state=onDelta(state,e.message.delta);
  if(e.message.type==="session.input_transcript.done")state=onDone(state,e.message.transcript);
 }
 const say=text=>feed({type:"session.input_transcript.done",transcript:text});
 say("Prepara la revisión");
 feed(event("response.created","old"));
 const ask=mobileVoiceQuestions(()=>state.turn);
 // Baseline: la validez se deduce solo del turno que llegó con la llamada.
 const coordinator=coordination.VoiceConfirmationTurns?new coordination.VoiceConfirmationTurns(ask,()=>state.turn,()=>scope):null;
 const question=coordinator?coordinator.ask(tool,inputArgs,"¿Confirmas?"):ask(tool,inputArgs,"¿Confirmas?");
 feed(event("response.done","old"));
 if(partialBefore)feed({type:"session.input_transcript.delta",delta:"Sí"});
 if(late)feed(event("response.created","next"));
 const response=event("response.output_item.done",late?"next":"old");
 const captured=state.turn;
 const call={...inputArgs,confirmationId:question.confirmationId};
 const lateCheck=()=>coordinator?.candidate(tool,call,captured,scope,input.awaitingVoice?.(response)===true,!state.final);
 const ticket=lateCheck();
 const verdict=(actual=call)=>ticket?coordinator.resolve(ticket,{...state,scope,stale:input.staleResponse(response)},tool,actual):state.turn===captured&&!input.staleResponse(response)?"current":"rejected";
 return {feed,say,call,question,tool,inputArgs,verdict,changeScope:()=>++scope};
}
for(const profile of ["iPhone","Android","escritorio"])test(profile+": llamada llega antes de la transcripción afirmativa, misma propuesta, un solo efecto",()=>{
 const f=fixture();
 f.feed({type:"session.input_transcript.delta",delta:"Sí"});
 assert.notEqual(f.verdict(),"confirmed","un fragmento no reautoriza");
 f.say("Sí");
 assert.equal(f.verdict(),"confirmed","la respuesta final exacta debe recuperar la confirmación");
 const ledger=new TurnEffects();
 const reservation=ledger.reserve(2,f.tool,f.call,101);
 assert.ok(takeVoiceConfirmation(f.tool,f.call));
 reservation.finish('{"saved":true,"verified":true}');
 assert.equal(ledger.reserve(2,f.tool,f.call,101).executed,false);
 assert.notEqual(f.verdict(),"confirmed","el permiso consumido no revive");
});
test("delta parcial anterior a la llamada necesita cierre afirmativo del mismo turno",()=>{
 const f=fixture({partialBefore:true});
 assert.equal(f.verdict(),"wait");
 f.say("Sí");
 assert.equal(f.verdict(),"confirmed");
 const no=fixture({partialBefore:true});no.say("No, no guardes");
 assert.equal(no.verdict(),"rejected");
});
test("una oferta clínica no se consume con un sí parcial aunque tenga palabras y turno nuevo",()=>{
 const ask=mobileVoiceQuestions(()=>7);
 const offer=ask("save_clinical_review",args,"¿Guardar?");
 const call={...args,confirmationId:offer.confirmationId};
 assert.equal(mobileClinicalStop("save_clinical_review",call,8,"Sí",false,false)?.executed,false);
 assert.equal(mobileClinicalStop("save_clinical_review",call,8,"Sí",false,true),undefined);
 assert.ok(takeVoiceConfirmation("save_clinical_review",call));
});
for(const text of ["No, no guardes","Sí, pero cambia la pieza","Abre otra ficha"])test("respuesta incompatible: "+text,()=>{
 const f=fixture(); f.say(text); assert.equal(f.verdict(),"rejected");
});
test("no reasocia otra ficha, otra revisión, un permiso anterior ni una respuesta de turno viejo",()=>{
 const f=fixture();f.say("Sí");
 assert.equal(f.verdict({...f.call,patientId:202}),"rejected");
 assert.equal(f.verdict({...f.call,revision:"r2"}),"rejected");
 f.changeScope();assert.equal(f.verdict(),"rejected");
 const old=fixture({late:false});old.say("Sí");assert.equal(old.verdict(),"rejected");
 const many=fixture();many.say("Pregunta distinta");many.say("Sí");assert.equal(many.verdict(),"rejected");
});
test("la pregunta de una propuesta de evolución protege la sesión sin convertirla en guardado",()=>{
 const result=JSON.stringify({prepared:true,saved:false,ready:true,saveOffer:{needsVoiceConfirmation:true,question:"¿Guardar?",confirmationId:"fixture"}});
 assert.equal(outputAwaitsAnswer(result),true);
 assert.equal(silenceVerdict({now:16000,startedAt:0,lastActivityAt:0,lastWorkAt:0,working:false,holdSeconds:0,awaitingAnswer:outputAwaitsAnswer(result)}).close,false);
});
test("coordinador común: presupuestos, documentos, agenda, pagos y odontograma no recuperan un permiso de otra operación",()=>{
 for(const tool of ["save_budget_draft","fill_clinical_document","send_appointment_email","register_budget_payment","mark_teeth","save_periodontal_exam"]){
  const f=fixture({tool,inputArgs:{patientId:101,revision:"r1"}});
  f.say("Sí");
  assert.equal(f.verdict(),"confirmed",tool);
  assert.equal(f.verdict({...f.call,revision:"r2"}),"rejected",tool);
  assert.ok(takeVoiceConfirmation(tool,f.call),tool);
  assert.equal(f.verdict(),"rejected",tool);
 }
});
test("las tres fases de la cola conservan el mismo filtro, lecturas independientes y causas separadas",async()=>{
 const {executionPolicy}=await import("../lib/niza-execution.ts");
 const {tools}=await import("../lib/niza-operations.ts");
 for(const name of Object.keys(tools)){
  const {kind}=executionPolicy(name,{});
  let base={kind,turnCurrent:true,responseStale:false,scopeChanged:false};
  assert.equal(coordination.executionContextProblem(base),undefined,name);
  assert.equal(coordination.executionContextProblem({...base,responseStale:true}),["effect","draft"].includes(kind)?"response_origin":undefined,name);
  assert.equal(coordination.executionContextProblem({...base,turnCurrent:false}),kind==="effect"?"turn_sequence":undefined,name);
  assert.equal(coordination.executionContextProblem({...base,scopeChanged:true}),kind==="effect"?"handoff_revision":undefined,name);
 }
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/voiceConfirmations\.candidate/);
 assert.match(panel,/voiceConfirmations\.resolve/);
 assert.ok((panel.match(/contextGate\(policy\.kind/g)||[]).length>=3);
 assert.match(panel,/reviewStands=\(\)=>!!accepted&&!!boundReview&&originScope===handoffScope\.current[\s\S]+canCommit:reviewStands/);
});
test("propuesta pendiente conserva los 45 segundos; guardado verificado o descarte cierra la tarea",async()=>{
 const {liveTaskUpdate,resumeInstruction}=await import("../lib/live-task.ts");
 const prepared=JSON.stringify({prepared:true,ready:true,saved:false,reviewId:"fixture"});
 const update=liveTaskUpdate("structure_clinical_evolution",prepared);
 assert.deepEqual(update,{kind:"evolucion",action:"start"});
 assert.equal(silenceVerdict({now:44000,startedAt:0,lastActivityAt:0,lastWorkAt:0,working:false,holdSeconds:0,taskOpen:true}).close,false);
 assert.equal(silenceVerdict({now:45000,startedAt:0,lastActivityAt:0,lastWorkAt:0,working:false,holdSeconds:0,taskOpen:true}).close,true);
 assert.deepEqual(liveTaskUpdate("save_clinical_review",'{"saved":true,"verified":true}'),{action:"clear"});
 assert.deepEqual(liveTaskUpdate("amend_clinical_review",'{"discarded":true}'),{action:"clear"});
 assert.match(resumeInstruction({kind:"evolucion",at:100},101),/No vuelvas a estructurar ni guardar automáticamente/);
});
test("un cambio de orden impide iniciar la escritura, sin borrar un comprobante de escritura ya verificada",async()=>{
 const {LiveDictationBridge}=await import("../lib/live-dictation-bridge.ts");
 const bridge=new LiveDictationBridge();let commits=0,canCommit=false;
 bridge.register({patientId:101,isOpen:()=>true,prepare:async()=>({prepared:true,saved:false,shown:false,message:"Propuesta"}),
   plan:()=>({found:true,ready:true,reviewId:"fixture",revision:"r1",message:"Plan"}),
   save:async()=>{commits++;canCommit=false;return {saved:true,verified:true}}});
 const request={patientId:101,reviewId:"fixture",revision:"r1",isCurrent:()=>true,canCommit:()=>canCommit};
 assert.equal((await bridge.saveReview(request)).saved,false);
 assert.equal(commits,0);
 canCommit=true;assert.equal((await bridge.saveReview(request)).verified,true);
 assert.equal(commits,1);
});
