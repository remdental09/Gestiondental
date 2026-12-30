// 29-dic-2026, Luis: «que los bloqueos no sigan». Una frase que SpeakDent no reconoce se pregunta; solo la detiene lo que la contradice.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ListedDayUnlock,ordersDayUnlock} from "../lib/niza-dia-agenda.ts";
import {messageContradicted,viewOffer,holdsBack,stopsNow} from "../lib/niza-doubt.ts";
import {appointmentCommunicationBlocked} from "../lib/niza-appointment-message.ts";
import {mobileMailDecision,newAppointmentEmailSession} from "../lib/live-appointment-email.ts";
import {sameUnlockAsked,VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation,takeVoiceConfirmation,voiceActionKey} from "../lib/live-voice-confirm.ts";

const today="2099-07-01",day="2099-07-07";
const block=(id,reason,start="08:00",end="20:00")=>({id,day,start,end,reason,repeat:"none",boxName:"Box A",revision:"r"+id});
const ctx={turn:3,scope:1,patient:null,words:true};
const plan=(text,blocks=[block(1,"Texto de prueba")],args={},c=ctx)=>{
  const listed=new ListedDayUnlock();
  listed.listed({from:day,to:day},{blocks,total:blocks.length},c,1000);
  return listed.plan({removeScope:"single",day,...args},text,c,today,2000);
};

test("una forma de pedir desconocida pregunta con el bloqueo real",()=>{
  for(const text of ["Hágale nomás con eso","Déjame ese día para atender","Sácame lo del martes","Despeja el 7 de julio","Ya no viajo, hazme espacio el martes","Que quede para pacientes","¿Me haces espacio el martes?"]){
    const p=plan(text);
    assert.equal(p.ask,!ordersDayUnlock(text,day,today),text+JSON.stringify(p));
    assert.equal(p.args.blockId,1);
  }
  assert.equal(plan("Hágale nomás con eso").ask,true);
  // La orden conocida sigue sin preguntar.
  assert.equal(plan("Desbloquea el martes").ask,false);
  assert.equal(plan("Hágale nomás",[block(1,"Uno"),block(2,"Dos")],{blockId:2}).args.blockId,2);
  const several=plan("Hágale nomás",[block(1,"Uno"),block(2,"Dos")]);
  assert.equal(several.needsChoice,true);
  assert.deepEqual(several.options.map(o=>o.reason),["Uno","Dos"]);
});
test("lo que contradice la orden no se pregunta como si fuera una duda",()=>{
  for(const text of ["No","No, déjalo así","Mejor no","No toques ese día","Espera","Olvídalo","Bloquéame el martes","Hazlo después","¿Qué bloqueos tengo?","Dime qué hay ese día","¿Qué día está bloqueado?","Consulta ese día","¿Está libre el martes?","Manténlo"]){
    const p=plan(text);
    assert.equal(p.blocked,true,text);
    assert.ok(!p.ask&&!p.needsChoice,text+p.reason);
  }
  assert.notEqual(plan("Despeja el jueves").ask,true);
  assert.notEqual(plan("Despeja el 8 de julio").ask,true);
  assert.equal(plan("Hazme espacio de diez a doce").reason,"unlock_hours");
});
test("sin palabras asentadas no hay duda que preguntar y una duda nunca ejecuta",()=>{
  assert.equal(plan("Hágale nomás",undefined,{},{...ctx,words:false}).reason,"unlock_order");
  const listed=new ListedDayUnlock();
  listed.listed({from:day,to:day},{blocks:[block(1,"Texto")],total:1},ctx,1000);
  assert.equal(listed.take({removeScope:"single",day},"Hágale nomás",ctx,today,2000).reason,"unlock_unclear");
  const empty=new ListedDayUnlock();
  assert.deepEqual(empty.lookup({removeScope:"single",day},"Hágale nomás",ctx,today,2000).query,{from:day,to:day});
  assert.equal(empty.lookup({removeScope:"single",day},"No, déjalo",ctx,today,2000),undefined);
});
test("el «sí» vale solo para el bloqueo preguntado y otra ficha u otro dato no lo usan",()=>{
  let turn=1;
  const turns=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>1);
  const exact=plan("Hágale nomás").args,short={removeScope:"single",day};
  const offer=turns.ask("remove_agenda_block",exact,"¿Retiro el bloqueo?");
  turns.askedFor(offer.confirmationId,"remove_agenda_block",short,null);
  turn=2;
  const id=offer.confirmationId;
  const full=turns.unlockAnswer({...short,confirmationId:id},null);
  assert.equal(full.blockId,1);
  assert.equal(turns.unlockAnswer({...short,blockId:9,confirmationId:id},null),undefined);
  assert.equal(turns.unlockAnswer({...short,confirmationId:"otro"},null),undefined);
  assert.equal(turns.unlockAnswer({...short,confirmationId:id},101),undefined);
  assert.equal(turns.unlockProblem(full,null),undefined);
  assert.equal(takeVoiceConfirmation("remove_agenda_block",full),true);
  assert.equal(takeVoiceConfirmation("remove_agenda_block",full),false);
  assert.equal(sameUnlockAsked(exact,voiceActionKey("remove_agenda_block",short),{...short,day:"2099-07-08"}),false);
});
test("recordatorios: sin canal reconocido WhatsApp se prepara y el correo pregunta, salvo que algo lo contradiga",()=>{
  const wa=text=>appointmentCommunicationBlocked("prepare_appointment_whatsapp",null,false,text,false);
  for(const text of ["Hágale nomás con eso","Avísale a la señora","Que le llegue el aviso"])assert.equal(wa(text),false,text);
  for(const text of ["","No le mandes nada","Espera","Hazlo después","Mándalo por correo","Mándale el presupuesto"])assert.equal(wa(text),true,text);
  assert.equal(messageContradicted("No, mándaselo","whatsapp"),false);
  assert.equal(appointmentCommunicationBlocked("send_appointment_email",null,false,"Hágale nomás",false),true,"el correo pasa antes por su pregunta");
  const session=newAppointmentEmailSession(),args={agendaRef:"app:1",patientId:1,day,time:"10:00"};
  assert.equal(mobileMailDecision(session,args,"Hágale nomás",1000,1000,true),"ask");
  session.pending={key:JSON.stringify([-1,1,day,"10:00"]),id:"q",askedAt:2000};
  assert.equal(mobileMailDecision(session,args,"Sí",1500,1500,true,600000),"ask","un «sí» anterior a la pregunta no la contesta");
  assert.equal(mobileMailDecision(session,args,"Sí, hazlo",200000,200000,true,600000),"confirm");
  assert.equal(mobileMailDecision(session,args,"No",200000,200000,true,600000),"denied");
});
test("vistas: ofrece una sola pregunta y nunca abre por su cuenta",()=>{
  const ask=question=>askVoiceConfirmation("show_app",{},question);
  const offer=viewOffer("Hágale nomás con eso",ask);
  assert.equal(offer.shown,false);assert.equal(offer.displayNotRequested,true);
  assert.equal(offer.needsVoiceConfirmation,true);assert.ok(!offer.blocked);
  for(const text of ["No me la muestres","Sin abrir nada","","Todavía no"])assert.equal(viewOffer(text,ask).confirmationId,undefined,text);
  assert.equal(holdsBack("Dale con eso"),false);
});
test("ofrecer una vista no desplaza ninguna pregunta pendiente, escrita o hablada",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.match(panel,/\[voiceConfirmations\.active\(\)\?\.name,written\]\.some\(name=>name&&name!==item\.name\)/);
});
test("repetir o apurar la orden de desbloquear no la corrige",()=>{
  for(const text of ["Desbloquea el martes, desbloquéalo","Quita el bloqueo, desbloquea el martes","Desbloquea el martes pero ahora","Desbloquea el martes. Sí, desbloquéalo"]){
    const p=plan(text);
    assert.equal(p.ask,false,text+JSON.stringify(p));assert.equal(p.args.blockId,1);
  }
});
test("una rectificación se pregunta y una negativa detiene",()=>{
  for(const text of ["Desbloquea el martes, perdón, el jueves","Desbloquea el martes, no el jueves","Desbloquea el martes, pero toda la serie"])assert.equal(plan(text).needsChoice,true,text);
  assert.equal(plan("Desbloquea el martes, pero solo la tarde").reason,"unlock_hours");
  for(const text of ["Desbloquea el martes, no lo desbloquees","Desbloquea el martes, pero espera","Desbloquea el martes, mejor no"]){
    const p=plan(text);assert.equal(p.blocked,true,text);assert.ok(!p.needsChoice,text+p.reason);
  }
});
test("un alto completo no se pregunta y otro box no se confunde",()=>{
  for(const text of ["No","No, espera","Espera un momento","Mejor no","No, no lo hagas","Cancélalo, por favor"])assert.equal(stopsNow(text),true,text);
  for(const text of ["Pero ahora","No, el viernes","El jueves viene mi hermana","Gracias",""])assert.equal(stopsNow(text),false,text);
  assert.equal(plan("Desbloquea el martes porque atiendo, solo en el Box B").needsChoice,true);
  assert.equal(plan("Desbloquea el martes porque atiendo, solo en el Box A").ask,true);
});

test("1308 · la retirada manda sobre la repetición, incluso con cortesía y sin puntuación",()=>{
  for(const tail of ["pero cancela el desbloqueo por favor","pero cancélalo por favor","pero alto","cancélalo, por favor","pero déjalo así gracias","desbloquéalo pero detente"]){
    const text="Desbloquea el martes "+tail;
    assert.equal(ordersDayUnlock(text,day,today),false,text);
    const p=plan(text);
    assert.ok(p.blocked&&!p.ask&&!p.needsChoice,text);
  }
  assert.equal(ordersDayUnlock("Desbloquea el martes pero primero revisa",day,today),false);
  assert.equal(ordersDayUnlock("Desbloquea el martes porque se canceló la reunión",day,today),true);
});
