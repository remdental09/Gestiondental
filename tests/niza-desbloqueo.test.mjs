import test from "node:test";
import assert from "node:assert/strict";
import { askVoiceConfirmation, describeLiveWrite, lateVoiceAffirmation, mobileVoiceQuestions, takeVoiceConfirmation, voiceWithdrawal } from "../lib/live-voice-confirm.ts";
import { VoiceConfirmationTurns } from "../lib/niza-coordination.ts";
import { ReviewReply, sameReviewAnswer } from "../lib/niza-review-acceptance.ts";
import { confirmsUnlock, reopensUnlock } from "../lib/niza-unlock-reply.ts";
import { TranscriptRecovery } from "../lib/niza-transcript-recovery.ts";

const tool="remove_agenda_block";
const args={blockId:7,revision:"r1",removeScope:"single",day:"2099-07-07",start:"10:00",end:"11:00",repeat:"none",reason:"Prueba",boxName:"Box A"};
const question=describeLiveWrite(tool,args);
function session(mobile=false){
  let turn=4,scope=2;
  const c=new VoiceConfirmationTurns(mobile?mobileVoiceQuestions(()=>turn):askVoiceConfirmation,()=>turn,()=>scope);
  const offer=c.ask(tool,args,question),id=offer.confirmationId;
  c.askedFor(id,tool,args,undefined);
  const reply=new ReviewReply();
  reply.offered(id,turn,question,tool);
  return {c,reply,id,call:{...args,confirmationId:id},next(){turn++;},switch(){scope++;},
    hear(text){reply.hear(turn,text);},answer(text){return {text,turn,scope,final:true,stale:false,fresh:false};}};
}

for(const mobile of [false,true])test("ab843e47 · respuestas parciales y recuperadas del mismo desbloqueo "+(mobile?"móvil":"PC"),()=>{
  for(const phrase of ["Sí","Sí, hazlo","Dale","Sí, claro","Sí, perfecto","Sí, dale, hazlo","Confirmado","Ya, sí, muchas gracias","Sí, está bien","Claro que sí","Sí, correcto, desbloquéalo","Sí, desbloquéalo","Sí, quita el bloqueo","Sí, elimínalo","Desbloquéalo","Niza, libera el horario por favor","Sí, retíralo","Confirmo el desbloqueo"]){
    const s=session(mobile);
    s.next(); s.hear(phrase);
    assert.equal(s.reply.problem(s.id),undefined,phrase);
    assert.ok(s.c.matchesRecovered(tool,s.call,s.answer(phrase)),phrase);
    assert.equal(takeVoiceConfirmation(tool,s.call),true);
    assert.equal(takeVoiceConfirmation(tool,s.call),false);
  }
});
test("solo desbloqueo, sin eco, preguntas, ambigüedad, cambio de día, de box o de alcance",()=>{
  for(const t of ["","Gracias","Perfecto","Sí, claro, a las tres","Sí, perfecto, pero mañana","Sí, dale, hazlo para toda la serie","Sí, claro, no lo hagas","¿Sí?","¿Desbloquéalo?","¿Confirmas el desbloqueo?",question,"No","No lo desbloquees","Espera","No lo quites","Sí, pero mañana","Sí, desde las 12","Sí, solo ese día","Sí, la serie completa","Sí, Box B","Sí, no lo hagas","Quita la cita","Si puedes","Sí, cambia el horario","Sí, libéralo y cancela la cita"]){
    const s=session();s.next();s.hear(t);
    assert.ok(s.reply.problem(s.id),t);
    assert.ok(!s.c.matchesRecovered(tool,s.call,s.answer(t)),t);
    s.c.revoke();
  }
  for(const t of ["No lo desbloquees","No retires el bloqueo","No liberes la hora","No lo quites"])
    assert.ok(voiceWithdrawal(tool,"effect",t),t);
  for(const name of ["cancel_app_appointment","remove_existing_evolution","delete_reminder","create_agenda_block"])
    assert.equal(lateVoiceAffirmation(name,"Sí, desbloquéalo"),false);
});

test("8a31fb7a · misma pregunta, sin doble avance al retirar el audio recuperado de la orden",()=>{
  const s=session();
  assert.equal(s.c.reviewForNextVoice(4,undefined),s.id);
  assert.equal(s.c.reviewForNextVoice(4,22),undefined);
  assert.equal(s.c.matchesRecovered(tool,s.call,s.answer("Sí")),false);
  s.next();s.hear("Sí, quita el bloqueo");
  const repeat=s.c.ask(tool,{...args,confirmed:true},question);
  assert.equal(repeat.confirmationId,s.id);assert.equal(repeat.alreadyAsked,true);
  assert.equal(s.c.repeatedOrder(tool,args,undefined).confirmationId,s.id);
  assert.equal(s.c.matchesRecovered(tool,s.call,s.answer("Sí, quita el bloqueo")),true);
  for(const change of [{revision:"r2"},{blockId:8},{removeScope:"series"},{occurrenceDay:args.day},{day:"2099-07-08"},{start:"10:30"},{end:"12:00"},{boxName:"Box B"},{reason:"Distinto"},{confirmationId:"otro"},{answer:"Sí"}])
    assert.equal(s.c.matchesRecovered(tool,{...s.call,...change},s.answer("Sí")),false);
  s.next();assert.equal(s.c.matchesRecovered(tool,s.call,s.answer("Sí")),false);
  s.switch();assert.equal(s.c.active(),undefined);s.c.revoke();
});

test("el rescate vale si el audio completo confirma y el parcial no lo contradice",()=>{
  // 30-dic: es el mismo audio. Un comienzo mal oído («Se», «Sí») no descarta la respuesta completa.
  for(const [p,f] of [["Sí","Desbloquéalo"],["Se","Sí, desbloquéalo"],["Desbloque","Sí, desbloquea el 7 de julio"]])
    assert.ok(sameReviewAnswer(p,f,tool,question),p+" / "+f);
  assert.ok(sameReviewAnswer("Sí, quita el blo","Sí, quita el bloqueo",tool));
  for(const [p,f] of [["No","Sí"],["Sí, pero","Sí"],["El 8 de julio","Sí"],["Sí, quita","No lo quites"],["¿Sí?","Sí"],["Sí","Sí, a las cuatro"]])
    assert.equal(sameReviewAnswer(p,f,tool),false);
});

async function backup(partial,full,allowed){
  let now=100,stamp;
  const log=[];
  const r=new TranscriptRecovery({scope:()=>"A",question:()=>"q",now:()=>now,stamp:()=>stamp,valid:()=>true,
    newVoice(){},suspendAuthority(){},observe(state,d){log.push([state,d?.reason]);},transcribe:async()=>full,
    sameAnswer:(p,f)=>sameReviewAnswer(p,f,tool),accept:()=>allowed});
  const frame=(ms,voice=false)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,true);}};
  frame(600);frame(400,true);stamp={turn:2,partial,scope:"A",question:"q"};r.partial(stamp,true);frame(1600);
  await new Promise(done=>setImmediate(done));return log.at(-1);
}
test("el diagnóstico distingue desacuerdo de texto y pérdida del turno sin registrar contenido",async()=>{
  assert.deepEqual(await backup("Sí, desblo","Sí, desbloquéalo",true),["recovered",undefined]);
  assert.deepEqual(await backup("No","Desbloquéalo",true),["discarded","incompatible"]);
  assert.deepEqual(await backup("Sí","Sí, desbloquéalo",false),["discarded","unbound"]);
});

// Solo tiempos y estados del Centro, relativos a la llamada. Las palabras de
// prueba se sustituyen a propósito. Los recorridos no contienen el dictado.
const rejections=[
  // recorrido, respaldo (+/- ms), completado, validación (ms), causa observada
  ["8a31fb7a",-4112,false,2540,"review_turn_same"],
  ["8a31fb7a",-5980,true,0,"confirmation_mismatch"],
  ["8a31fb7a",-8813,true,1,"confirmation_mismatch"],
  ["ab843e47",339,true,356,"confirmation_mismatch"],
  ["ab843e47",-888,true,1,"confirmation_mismatch"],
  ["ab843e47",793,false,3359,"review_reply_not_affirmative"],
  ["ab843e47",-1633,false,2539,"review_reply_not_affirmative"]
];
for(const [flow,backupAt,completed,gateAt,cause] of rejections){
  test(flow+" · "+cause+" · respaldo a "+backupAt+" ms",()=>{
    for(const text of ["Sí, desbloquéalo","No lo desbloquees","Sí, pero mañana"]){
      const s=session();
      const problem=()=>s.c.unlockProblem(s.call,undefined)??s.reply.problem(s.id);
      if(cause==="review_turn_same"){
        assert.equal(problem(),cause);
        assert.equal(s.c.clarifyUnlock(s.id),true);
        assert.equal(s.c.clarifyUnlock(s.id),false);
        assert.equal(problem(),cause);
      }
      s.next();
      if(backupAt>0&&completed){
        s.hear(text.slice(0,6));
        assert.ok(problem());
      }
      if(completed&&backupAt<=gateAt)s.reply.recovered(text);
      s.hear(text);
      if(text==="Sí, desbloquéalo"){
        assert.equal(problem(),undefined);
        assert.equal(s.c.unlockProblem({...s.call,start:"09:00"},undefined),"review_args_mismatch");
        assert.equal(s.c.unlockProblem({...s.call,answer:text},undefined),"review_model_answer");
        assert.equal(s.c.unlockProblem({...s.call,confirmationId:"otra"},undefined),"review_confirmation_wrong");
        assert.equal(s.c.unlockProblem(s.call,12),"review_scope_changed");
        assert.equal(takeVoiceConfirmation(tool,s.call),true);
        assert.equal(problem(),"review_permission_absent");
      }else assert.ok(problem());
      s.c.revoke();
    }
  });
}

// 30-dic-2026, 9:55 a 9:56 (iPhone, manos libres): la segunda propuesta se rechazó tres veces y Niza quedó callada.
// El registro no guarda la frase; estas son de laboratorio y cubren cada causa.
const offer=describeLiveWrite(tool,{...args,day:"2026-12-31",reason:"Año nuevo"}),today="2026-12-30";
test("la respuesta se coteja con la pregunta, no con una lista de frases",()=>{
  for(const t of ["Sí po","Claro","Correcto","Ya po","Sí, desbloquea el jueves","Desbloquea el jueves 31 de diciembre","Quita ese","Sí, bórralo","Sí, el de las diez",
    "Sí, el de año nuevo","Sí, mañana","Sí, porque no viajo","Sí, de diez a once","Te dije que sí","Sí, desbloquea el 31 en el Box A","Quiero que lo desbloquees","Sí, desbloquea el 31 de diciembre de 2026","¿Me desbloqueas el jueves?","¿Puedes desbloquear el jueves?"])
    assert.ok(confirmsUnlock(t,offer,today),t);
  for(const t of ["","Gracias","Perfecto","¿Sí?","¿Lo desbloqueo?","¿Cómo puedes desbloquear el jueves?","Sí, desbloquea el viernes","Sí. Desbloquea también el viernes","Sí, el 30","Sí, a las diez",
    "Sí, el de las once","Sí, solo ese día","Sí, Box B","Quita la cita","Sí, déjalo bloqueado","Sí, si puedes","Sí, pasado mañana","Sí, ya no quiero","Sí, está bloqueado","Sí, porque mejor el viernes","Los dos","Que no lo quites","Sí, desbloquea el 31 de diciembre de 2027","Sí, el 31 de diciembre del 2027",offer])
    assert.ok(!confirmsUnlock(t,offer,today),t);
});
test("un «sí» ya dado sigue en pie tras otra frase, salvo que la niegue o cambie la propuesta",()=>{
  for(const [later,stands] of [["Gracias",true],["Abra la boca, por favor",true],["Sí",true],["No, espera",false],["Mejor el viernes",false],["El 8 de julio",false],["Solo la tarde",false],["Déjalo",false],["El de vacaciones",false],["Vacaciones",false],["Retíralo después",false],["Más tarde",false],["Cuando termine",false],["El 31 de diciembre de 2027",false]]){
    const s=session();
    s.next();s.hear("Sí");s.next();s.hear(later);
    assert.equal(!(s.c.unlockProblem(s.call,undefined)??s.reply.problem(s.id)),stands,later);
    s.c.revoke();
  }
  // En la misma frase, lo que sigue al «sí» se lee completo.
  const s=session();s.next();s.hear("Sí");s.hear("Sí, está bloqueado");assert.ok(s.reply.problem(s.id));s.c.revoke();
  assert.ok(reopensUnlock("Mejor el viernes",offer,today));assert.ok(!reopensUnlock("Sí, el jueves",offer,today));
});
test("cada respuesta que no se entiende permite volver a preguntar; un reintento sin voz nueva no",()=>{
  const s=session();
  for(const t of ["¿Qué día es?","Eh, bueno, a ver","¿Cuál?"]){
    s.next();s.hear(t);
    assert.ok(s.reply.problem(s.id),t);
    assert.equal(s.c.clarifyUnlock(s.id),true,t);
    assert.equal(s.c.clarifyUnlock(s.id),false,t);
  }
  s.next();s.hear("Sí, desbloquéalo");
  assert.equal(s.c.unlockProblem(s.call,undefined)??s.reply.problem(s.id),undefined);
  assert.equal(takeVoiceConfirmation(tool,s.call),true);s.c.revoke();
});
