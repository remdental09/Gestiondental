import test from "node:test";
import assert from "node:assert/strict";
import {ordersDayUnlock,agendaOrderProblem,standingAgendaOrder} from "../lib/niza-dia-agenda.ts";
import {declinesAction,voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {changesOrder,orderStands} from "../lib/niza-order-hold.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";

// Frases de laboratorio. GPT-Live ya eligió la herramienta y el día es el del bloqueo: jueves 31.
const today="2026-12-29",day="2026-12-31";
const unlocks=t=>ordersDayUnlock(t,day,today);

test("liberar un día: las formas corrientes de pedirlo no se rechazan",()=>{
  for(const t of ["Desbloquea el 31 de diciembre","Desbloquéame el jueves","Desbloquea pasado mañana","Vuelve a desbloquear el 31","Habilita el jueves",
    "Deja libre el jueves","Déjame disponible el 31","Libera el jueves","Saca el bloqueo del jueves","Oye Niza, desbloquea el jueves","Desbloquea el jueves nomás",
    "Sí, desbloquea el jueves","Si, desbloquéalo","No, desbloquea el jueves","Al final sí voy a trabajar el jueves, desbloquéalo","Me equivoqué, desbloquea el jueves",
    "Desbloquea el jueves para agendar una cita","Desbloquea el jueves, que tengo un paciente","¿Me desbloqueas el jueves?","Desbloquea el treinta y uno de diciembre",
    "Voy a trabajar el jueves, así que desbloquéalo","Tengo que trabajar el jueves, desbloquea ese día"])assert.ok(unlocks(t),t);
});
test("liberar un día: una negativa, otra fecha, un tramo o una pregunta siguen deteniendo",()=>{
  for(const t of ["No desbloquees el jueves","No, no lo desbloquees","Desbloquea el jueves, no, mejor no","Espera, no lo desbloquees todavía","Desbloquea el viernes","Desbloquea el 30",
    "Desbloquea el jueves o el viernes","Desbloquea el jueves, no, el viernes","Bloquea el jueves","Desbloquea solo la tarde del jueves","Desbloquea toda la serie","Déjalo bloqueado",
    "Olvídalo","Desbloquea el jueves de 10 a 11","Desbloquea la agenda desde el jueves","Recuérdame desbloquear el jueves","¿Cómo desbloqueo el jueves?","Libera el 7"])
    assert.equal(unlocks(t),false,t);
});
test("bloquear y desbloquear pasan por la misma comprobación",()=>{
  const block=t=>agendaOrderProblem("create_agenda_block",{day},t,today),unlock=t=>agendaOrderProblem("remove_agenda_block",{day},t,today);
  for(const [verb,check] of [["Bloquea",block],["Desbloquea",unlock]]){
    assert.equal(check(verb+" el jueves"),undefined,verb);
    assert.equal(check(verb+" el jueves, por favor"),undefined,verb);
    assert.ok(check(verb+" el viernes"),verb+": otra fecha");
    assert.ok(check(verb+" el jueves, no, mejor no"),verb+": retirada");
  }
  assert.ok(block("Bloquea el jueves, no, el viernes"));assert.ok(block("Bloquea mañana"));
  for(const t of ["Bloquea pasado mañana","Bloquea el jueves y el viernes","Bloquea el viernes, no, el jueves","Bloquea el jueves por la mañana","Bloquéalo","Bloquea el box 2 el jueves"])
    assert.equal(block(t),undefined,t);
  assert.ok(block("No bloquees el jueves"));assert.ok(unlock("No desbloquees el jueves"));
});
test("un «gracias» o una frase al paciente no reemplazan la orden; un «no» o una corrección, sí",()=>{
  const heard=[{turn:4,text:"Desbloquea el jueves"}];
  const standing=(text,tool="remove_agenda_block")=>standingAgendaOrder(heard,{turn:5,text},t=>changesOrder(t,tool));
  for(const t of ["Gracias","Muchas gracias, Niza"])assert.equal(standing(t).turn,4,t);
  for(const t of ["No, espera","No lo hagas","Mejor el viernes"])assert.equal(standing(t).turn,5,t);
  const mark={turn:1,text:"Marca la 16 con corona",withdrawals:0,scope:0,at:0};
  const stands=t=>orderStands(mark,100,{heard:[{turn:1,text:mark.text},{turn:2,text:t}],withdrawals:0,scope:0},"mark_teeth");
  for(const t of ["un segundo","la boca más abierta","dos minutos más"])assert.ok(stands(t),t);
  for(const t of ["no, la 17","no la marques"])assert.equal(stands(t),false,t);
});
test("lo que se cuenta de otra persona no es una negativa a Niza",()=>{
  for(const [tool,text] of [["create_agenda_block","Bloquea el jueves, no voy a estar"],["create_agenda_block","Bloquea el jueves que no quiero agendar pacientes"],
    ["create_appointment","Agéndala el jueves, está en lista de espera"],["move_app_appointment","Pásala al jueves porque ahora no puede venir"],
    ["mark_teeth","Marca caries en la 16 que no se aplicó flúor"],["save_clinical_review","Sí, guárdala, no le falta nada"]])
    assert.equal(declinesAction(tool,text)||voiceWithdrawal(tool,"effect",text),false,text);
  for(const [tool,text] of [["create_agenda_block","Bloquea el jueves, no, espera"],["create_agenda_block","No bloquees el jueves"],["create_appointment","No la agendes"],
    ["create_appointment","Espera"],["move_app_appointment","No, espera"],["mark_teeth","No la marques"],["save_clinical_review","No la guardes"],["document_email","No lo mandes"]])
    assert.ok(declinesAction(tool,text)||voiceWithdrawal(tool,"effect",text),text);
});
test("el registro une lo pedido, la herramienta, el recibo y lo anunciado en cualquier escritura",()=>{
  const run=(order,tool,out,replies)=>{
    const log=[],m=new ClinicalMonitor(e=>log.push(e));
    m.intent.voiceSession("hands");m.intent.heard(1,"hands",order);
    const op=m.begin(tool,"hands",performance.now(),()=>[]);
    if(replies.before)m.intent.reply(replies.before);
    op.finish(out);
    m.intent.reply(replies.after??replies.before,true);m.stop("closed");
    assert.ok(log.every(e=>validOperation(e)));assert.ok(!JSON.stringify(log).includes(order));
    return log.at(-1).points;
  };
  const has=(points,stage,code)=>points.some(p=>p.stage===stage&&(!code||p.code===code));
  const receipt={saved:true,verified:true};
  const good=run("Guarda el presupuesto","save_budget_draft",receipt,{after:"Guardé el presupuesto."});
  assert.ok(has(good,"want_save_budget","ok")&&has(good,"link_save_budget_draft","ok")&&has(good,"said_done","ok")&&!has(good,"early_claim"));
  const early=run("Guarda el presupuesto","save_budget_draft",receipt,{before:"Guardé el presupuesto."});
  assert.ok(has(early,"early_claim","uncertain"),JSON.stringify(early));assert.ok(has(early,"said_done","uncertain"));
  const free=run("Déjame libre el jueves","remove_agenda_block",{saved:true,verified:true,removed:true,blockId:8},{after:"Desbloqueé el día"});
  assert.ok(has(free,"want_unlock_day","ok"),JSON.stringify(free));
});
