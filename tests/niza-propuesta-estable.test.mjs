import {test} from "node:test";
import assert from "node:assert/strict";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {mobileVoiceQuestions,takeVoiceConfirmation,pendingVoiceConfirmation,VOICE_CONFIRM_TTL_MS} from "../lib/live-voice-confirm.ts";
import {LiveInputTurns} from "../lib/live-transcript-turn.ts";
import {writeReviewNote} from "../lib/niza-review-write.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";

const name="save_clinical_review",args={patientId:101,reviewId:"exercise",revision:"a"};
function create(){
 let turn=3,scope=1;
 const c=new VoiceConfirmationTurns(mobileVoiceQuestions(()=>turn),()=>turn,()=>scope);
 const ask=(input=args,now=Date.now())=>c.ask(name,input,"¿Guardo la evolución?",now);
 const confirm=(text="Sí")=>c.matchesRecovered(name,{...args,confirmationId:c.bindReview(args)},
   {turn,scope,stale:false,fresh:false,final:true,text});
 return {c,ask,confirm,next:()=>++turn,move:()=>++scope};
}
test("una propuesta y una firma de voz incluso si el modelo vuelve a leerla tras el sí",()=>{
 const a=create(),q=a.ask();a.next();
 for(let i=0;i<10;i++)assert.equal(a.ask().confirmationId,q.confirmationId);
 assert.ok(a.confirm());assert.ok(!a.confirm("Sí, pero no guardes"));
 const call={...args,confirmationId:q.confirmationId};
 assert.equal(a.c.bindReview({...call,confirmationId:"otra"}),undefined);
 assert.ok(takeVoiceConfirmation(name,call));assert.equal(takeVoiceConfirmation(name,call),false);
 assert.ok(!a.confirm());assert.notEqual(a.ask().confirmationId,q.confirmationId);
});
test("una lectura no amplía el plazo y el cambio de paciente, revisión o conexión hace caducar la propuesta",()=>{
 for(const delta of [{revision:"b"},{reviewId:"other"},{patientId:202}]){
   const a=create(),prior=a.ask();a.next();assert.notEqual(a.ask({...args,...delta}).confirmationId,prior.confirmationId);
   assert.equal(pendingVoiceConfirmation(name,{...args,confirmationId:prior.confirmationId}),false);
   assert.equal(a.c.bindReview(args),undefined);
 }
 const a=create(),now=Date.now(),prior=a.ask(args,now);
 assert.equal(a.ask(args,now+VOICE_CONFIRM_TTL_MS-1).confirmationId,prior.confirmationId);
 assert.notEqual(a.ask(args,now+VOICE_CONFIRM_TTL_MS).confirmationId,prior.confirmationId);
 a.move();assert.equal(a.c.bindReview(args),undefined);
 const b=create();b.ask();b.next();b.c.revoke();assert.ok(!b.confirm());
});
test("una aclaración permite otro turno, las llamadas repetidas no cuentan como respuestas",()=>{
 const a=create(),q=a.ask();a.next();
 assert.equal(a.c.retryReply(args),1);assert.equal(a.c.retryReply(args),1);
 assert.equal(a.confirm(),false);a.next();assert.ok(a.confirm());
 assert.equal(a.c.retryReply(args),2);assert.equal(a.c.bindReview(args),q.confirmationId);
 a.next();a.next();assert.ok(!a.confirm(),"otra conversación no hereda el permiso");
});
test("Live sin item_id: una respuesta retrasada con tiempos anteriores no aprueba una pregunta posterior",()=>{
 const t=new LiveInputTurns();
 t.read({type:"session.input_transcript.delta",start_ms:400,end_ms:1100,delta:"Prepara la ficha"});
 t.asked();
 t.read({type:"session.output_transcript.delta",start_ms:1300,end_ms:1500,delta:"¿Guardo?"});
 t.read({type:"session.input_transcript.delta",start_ms:850,end_ms:980,delta:"Sí"});
 assert.equal(t.replyInWindow(),false);
});
test("segmento ligado desde el micrófono a la pregunta, incluso si la voz de Live empieza con una letra",async()=>{
 for(const replace of [false,true]){
  let now=100,question="q1",accepted=0,release;
  const stamp={turn:1,scope:"s",partial:"S",question};
  const r=new TranscriptRecovery({stamp:()=>stamp,scope:()=>"s",valid:()=>true,now:()=>now,question:()=>question,
   newVoice(){},suspendAuthority(){},observe(){},accept(_stamp,text){assert.equal(text,"Sí");accepted++;return true},
   transcribe:()=>new Promise(resolve=>{release=resolve})});
  function frames(n,voice=false){while(n--){now+=50;r.frame(new Int16Array(800),voice,true)}}
  frames(7);r.partial(stamp,true);frames(5,true);frames(28);
  if(replace)question="q2";release("Sí");await new Promise(res=>setImmediate(res));
  assert.equal(accepted,replace?0:1);
 }
});
const note={patientId:101,requestId:"test-request",title:"Prueba",body:"Dictado ficticio",clinicalDate:"2026-12-25"};
const scope="b".repeat(64);
test("si se pierde el acuse, solo se lee por clave y se compara la ficha, el texto, la fecha y el estado",async()=>{
 for(const mismatch of [null,{patientId:99},{status:"anulada"},{clinicalDate:"2026-01-01"},{requestId:"other"},{body:"Otra versión"},{id:-1}]){
  let writes=0,reads=0;
  const save=writeReviewNote(note,scope,async data=>{
    assert.equal(data.expectedBudgetScope,scope);assert.equal(data.requestId,note.requestId);writes++;throw new TypeError("network");
  },async(_url,init)=>{
    assert.deepEqual(JSON.parse(init.body),{action:"readQuickEvolution",patientId:101,requestId:note.requestId,expectedBudgetScope:scope});
    reads++;return Response.json({note:{...note,id:42,status:"vigente",...mismatch}});
  });
  if(mismatch)await assert.rejects(save);else assert.equal((await save).note.id,42);
  assert.equal(writes,1);assert.equal(reads,1);
 }
});
test("un acuse de otra ficha no autoriza continuar, y sin identidad no comienza ninguna escritura",async()=>{
 const wrong=async()=>({note:{...note,id:7,patientId:202}});
 await assert.rejects(writeReviewNote(note,scope,wrong,async()=>new Response(null,{status:409})));
 let sent=0;await assert.rejects(writeReviewNote(note,"",async()=>{sent++;return {}}));assert.equal(sent,0);
});
test("sin fragmentos solo se acepta la pregunta pronunciada, y un final contradictorio tardío revoca incluso con ID nuevo",()=>{
 for(const item_id of [undefined,"late-123"]){
   const t=new LiveInputTurns(),question="¿Guardo la evolución?";
   t.read({type:"session.input_transcript.delta",start_ms:5,end_ms:140,delta:"Evoluciona"});
   t.asked();
   assert.equal(t.recoverAnswer(question,"Sí",180),null);
   t.read({type:"session.output_transcript.delta",start_ms:170,end_ms:560,delta:question},560);
   assert.equal(t.heardQuestion("¿Guardo el presupuesto?",650),false);
   assert.equal(t.heardQuestion(question,16000),false);
   assert.ok(t.recoverAnswer(question,"Sí",810));
   assert.equal(t.recoverAnswer(question,"Sí",820),null);
   assert.equal(t.recoveredConflict({type:"session.input_transcript.done",item_id,transcript:"No guardes"}),true);
   assert.equal(t.recoveredConflict({type:"session.input_transcript.delta",delta:" pero no guardes"}),true);
   assert.equal(t.localVoiceBoundary(),true);
 }
});
test("sin delta de Live, dos audios distintos son dos respuestas y una llamada duplicada no cuenta",()=>{
 const a=create();a.ask();assert.equal(a.c.retryReply(args),0);
 assert.equal(a.c.retryReply(args,1),1);assert.equal(a.c.retryReply(args,1),1);assert.equal(a.c.retryReply(args,2),2);
});
test("el guardado solo texto evita inferencias de odontograma y rechaza notas anuladas",async()=>{
 const write=async data=>{assert.equal(data.chartHandled,true);return {note:{...note,id:42,status:"anulada"}}};
 await assert.rejects(writeReviewNote({...note,noteOnly:true},scope,write,async()=>new Response(null,{status:409})));
});
test("el descarte sin código no consume el permiso de los mismos borradores y una nueva revisión lo revoca",()=>{
 const a=create(),op="discard_budget_draft",target={patientId:101,draftIds:["uno","dos"]};
 const rows=target.draftIds.map(draftId=>({patientId:101,draftId,revision:"1"}));
 const ask=(data)=>a.c.ask(op,target,"¿Descarto estos borradores?",undefined,data).confirmationId;
 const first=ask(rows);a.next();
 assert.equal(takeVoiceConfirmation(op,target),false);
 assert.equal(ask(rows),first);
 const changed=ask([rows[0],{...rows[1],revision:"2"}]);
 assert.notEqual(changed,first);assert.equal(takeVoiceConfirmation(op,{...target,confirmationId:first}),false);
 assert.ok(takeVoiceConfirmation(op,{...target,confirmationId:changed}));
 assert.equal(takeVoiceConfirmation(op,{...target,confirmationId:changed}),false);
 for(const bad of [null,rows.slice(1),[rows[0],{...rows[1],patientId:202}],rows.slice().reverse()])assert.notEqual(ask(bad),ask(bad));
});

test("revocar el dictado previo conserva una sola pregunta de la misma ficha sin conceder el sí",async()=>{
 const {clearMobileClinicalOffers}=await import("../lib/live-voice-confirm.ts");
 const a=create(),other=create(),q=a.ask(),second=other.ask();
 assert.equal(a.c.reviewForNextVoice(2,101),undefined);
 assert.equal(a.c.reviewForNextVoice(3,202),undefined);
 assert.equal(a.c.reviewForNextVoice(3,101),q.confirmationId);
 clearMobileClinicalOffers(a.c.reviewForNextVoice(3,101));
 assert.equal(pendingVoiceConfirmation(name,{...args,confirmationId:second.confirmationId}),false);
 assert.equal(a.c.bindReview(args),q.confirmationId);
 assert.equal(a.confirm(),false);
 a.next();assert.equal(a.confirm("No"),false);assert.equal(a.confirm(),true);
 assert.equal(a.c.reviewForNextVoice(4,101),undefined);
 a.c.retryReply(args);assert.equal(a.c.reviewForNextVoice(4,101),undefined);
 clearMobileClinicalOffers();assert.equal(a.c.bindReview(args),undefined);
});

test("confirmación directa solo para la revisión ofrecida y la respuesta afirmativa inmediata",()=>{
 const a=create(),q=a.ask(),call={...args,confirmationId:q.confirmationId};
 a.next();
 const reply={turn:4,scope:1,stale:false,fresh:false,final:false,text:"Sí, guárdala."};
 for(const text of ["Sí","Dale","Guarda la evolución","Sí, guárdala."])
   assert.ok(a.c.directReviewAnswer(call,{...reply,text}));
 for(const text of ["","S","Sí, pero","Sí no","No guardes","¿Sí?","Sí, cambia la fecha","Guarda el presupuesto"])
   assert.ok(!a.c.directReviewAnswer(call,{...reply,text}));
 for(const change of [{turn:3},{turn:5},{scope:2},{stale:true},{fresh:true},{final:true}])
   assert.ok(!a.c.directReviewAnswer(call,{...reply,...change}));
 for(const change of [{patientId:102},{reviewId:"x"},{revision:"b"},{confirmationId:undefined},{confirmationId:"x"}])
   assert.ok(!a.c.directReviewAnswer({...call,...change},reply));
 assert.ok(takeVoiceConfirmation(name,call));
 assert.ok(!a.c.directReviewAnswer(call,reply));
});
test("la confirmación directa requiere la pregunta pronunciada y no admite voz abierta ni solapada",()=>{
 const question="¿Guardo la evolución?";
 for(const start of [150,250]){
   const t=new LiveInputTurns();
   t.read({type:"session.input_transcript.delta",delta:"Prepara",start_ms:0,end_ms:50},5);
   t.asked();
   t.read({type:"session.output_transcript.delta",delta:question,start_ms:100,end_ms:200},10);
   t.read({type:"input_audio_buffer.speech_started",item_id:"a"},11);
   t.read({type:"session.input_transcript.delta",item_id:"a",delta:"Sí",start_ms:start,end_ms:350},12);
   assert.ok(!t.answeredQuestion(question));
   t.read({type:"input_audio_buffer.speech_stopped",item_id:"b"},13);
   assert.ok(!t.answeredQuestion(question));
   t.read({type:"input_audio_buffer.speech_stopped",item_id:"a"},14);
   assert.equal(t.answeredQuestion(question),start===250);
   assert.ok(!t.answeredQuestion("¿Guardo la cita?"));
   t.asked();assert.ok(!t.answeredQuestion(question));
 }
});
test("Guarda después de releer es una orden nueva contra la misma propuesta, sin renovar el permiso",()=>{
 const a=create(),q=a.ask();a.next();assert.equal(a.ask().confirmationId,q.confirmationId);a.next();
 const reply={turn:5,scope:1,stale:false,fresh:false,final:true,text:"Guarda"};
 const order=(x={},r={})=>a.c.orderFor(name,{...args,...x},{...reply,...r});
 assert.equal(order().id,q.confirmationId);
 for(const text of ["No","No guardes","Guarda el presupuesto","Sí, pero agrega algo","¿Guarda?"," "])
   assert.equal(order({},{text}),undefined);
 for(const change of [{scope:2},{stale:true},{turn:3},{final:false},{fresh:true}])assert.equal(order({},change),undefined);
 for(const change of [{patientId:102},{reviewId:"x"},{revision:"b"},{confirmationId:"x"},{answer:"sí"}])assert.equal(order(change),undefined);
 assert.ok(takeVoiceConfirmation(name,{...args,confirmationId:q.confirmationId}));
 assert.equal(order(),undefined);
 const b=create();b.ask();b.next();b.next();assert.equal(b.c.orderFor(name,args,reply),undefined);
});
test("un permiso vencido, uno revocado y una autorización usada no son equivalentes",()=>{
 const a=create(),q=a.ask(args,Date.now()-VOICE_CONFIRM_TTL_MS-5);a.next();
 const reply={turn:4,scope:1,stale:false,fresh:false,final:true,text:"Guarda la evolución"};
 assert.equal(a.c.orderFor(name,args,reply)?.expired,true);
 assert.equal(a.c.orderFor(name,args,{...reply,text:"Sí"}),undefined);
 assert.equal(takeVoiceConfirmation(name,{...args,confirmationId:q.confirmationId}),false);
 assert.equal(a.c.orderFor(name,args,reply),undefined);
 const b=create();b.ask();b.next();b.c.revoke();assert.equal(b.c.orderFor(name,args,reply),undefined);
});
