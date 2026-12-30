import test from "node:test";
import assert from "node:assert/strict";
import {LiveStopLedger} from "../lib/live-stop-ledger.ts";
import {OrderAfterStop,holdsBack} from "../lib/live-order-resume.ts";
import {voiceWithdrawal} from "../lib/live-voice-confirm.ts";

const orders=["Evoluciona a la paciente de recién","Hoy le hice una resina en la 16, no refiere dolor","Busca a la señora de las diez","Quiero evolucionar a Prueba Uno",
 "La ficha de Prueba Uno","No, ábrela","Pásame a la siguiente paciente"];
const run=(source,text,{late=true}={})=>{
 const ledger=new LiveStopLedger(),order=new OrderAfterStop();
 ledger.queued("vieja","save_budget_draft");
 ledger.stop(source);order.stop();order.beginPhrase();order.heard(text,5000);
 const mine=order.mayBelong(late?5300:4000);
 ledger.queued("nueva","open_patient_record");
 if(mine&&order.readyForCall(6200,ledger.takeover)){order.resume();ledger.newOrder(6200);ledger.release("nueva");}
 assert.equal(ledger.blocks("vieja","write","save_budget_draft"),true,"lo cancelado no revive");
 return !ledger.blocks("nueva","navigate","open_patient_record");
};
test("tras un clic, una tecla o la rueda, la orden nueva que Niza ya entendió se cumple",()=>{
 for(const source of ["stop_pointer","stop_key","stop_wheel"])for(const text of orders)assert.equal(run(source,text),true,source+": "+text);
});
test("«detente», el botón y Esc siguen exigiendo una instrucción clara para reanudar",()=>{
 for(const source of ["stop_voice","stop_chat","stop_button","stop_escape","stop_tool"])assert.equal(run(source,"La ficha de Prueba Uno"),false,source);
 assert.equal(run("stop_voice","Abre la ficha de Prueba Uno"),true);
});
test("un «detente», el botón o Esc después del clic mandan sobre el clic",()=>{
 for(const source of ["stop_voice","stop_chat","stop_button","stop_escape"]){
  const ledger=new LiveStopLedger();ledger.stop("stop_pointer");ledger.stop(source);ledger.stop("stop_key");
  assert.equal(ledger.takeover,false,source);assert.equal(ledger.stopSource,source);
 }
 const ledger=new LiveStopLedger();ledger.stop("stop_pointer");ledger.stop("stop_tool");
 assert.equal(ledger.takeover,true,"la herramienta sin orden no cambia el origen");
});
test("una negativa, un aplazamiento, un ruido o una respuesta anterior no reanudan",()=>{
 for(const text of ["No","Sí","Niza","Gracias, Niza","No la abras","No, espera","Espera un momento","Ábrela después","No hagas nada","Detente","Abre la ficha, no","No guardes nada"]){
  assert.equal(holdsBack(text),true,text);assert.equal(run("stop_pointer",text),false,text);
 }
 assert.equal(run("stop_pointer","Evoluciona a la paciente de recién",{late:false}),false);
});
test("«No, bloquea mañana» ordena; «no bloquees» sigue retirando",()=>{
 const veto=text=>voiceWithdrawal("create_agenda_block","effect",text);
 for(const text of ["No, bloquea mañana de 3 a 5","No, bloquéalo"])assert.equal(veto(text),false,text);
 for(const text of ["No bloquees mañana","No, no lo bloquees","No","Bloquea mañana, no"])assert.equal(veto(text),true,text);
});
test("30-dic: tras «Detener», bloquear una fecha es una instrucción clara",()=>{
 for(const source of ["stop_voice","stop_button","stop_escape"]){
  for(const text of ["Bloquea el viernes","Bloquéame el 2 de enero todo el día","Necesito que bloquees el lunes","Bloquea el viernes después de las tres","Sí, continúa","Sí, bloquéalo","Desbloquea el lunes"])
   assert.equal(run(source,text),true,source+": "+text);
  for(const text of ["Sí","No bloquees el viernes","Bloquea el viernes, no","Todavía no bloquees nada","Espera, bloquea después","Si bloqueas el viernes, avísame","Si abre la agenda, me avisas","Ayer bloqueamos el viernes"])
   assert.equal(run(source,text),false,source+": "+text);
 }
});
test("tras un cierre sin identificador, la orden siguiente conserva la identidad de su turno",()=>{
 const order=new OrderAfterStop(),before=Symbol(),next=Symbol();
 order.heard("Busca a Prueba Uno",1000,false,before);order.stop();
 order.heard("Abre la ficha",5000,false,next);assert.equal(order.phraseInput,next);
 order.stop();order.heard("Abre la agenda",9000,false,next);
 assert.notEqual(order.phraseInput,next,"una respuesta anterior del mismo turno no se libera");
});
