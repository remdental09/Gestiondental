import test from "node:test";
import assert from "node:assert/strict";
import {changesOrder,onlyCourtesy,orderStands,rememberHeard} from "../lib/niza-order-hold.ts";
import {TurnEffects} from "../lib/niza-execution.ts";

test("lo que se oye después de una orden no la anula, salvo una negativa, una corrección o un dato que la cambia",()=>{
 for(const said of ["por favor","gracias","muchas gracias","abre un poco más la boca","abre la agenda","a ver","de acuerdo","mmm","por",""])
  assert.equal(changesOrder(said),false,said);
 for(const said of ["no","no la guardes","espera","pero agrega otra caja","a las once","con dos cajas","mejor el martes","el de Ana","para mañana","detente","anúlala","a Pedro"])
  assert.equal(changesOrder(said),true,said);
});
test("la orden se compara con el momento en que Niza empezó a responder",()=>{
 const mark={turn:7,text:"Envía el consentimiento",withdrawals:1,scope:4,at:1000};
 const now={heard:[{turn:6,text:"a las once"},{turn:7,text:"Envía el consentimiento"}],withdrawals:1,scope:4};
 assert.equal(orderStands(mark,1500,now),true);
 assert.equal(orderStands(mark,1500,{...now,heard:[...now.heard,{turn:8,text:"a las once"}]}),false);
 assert.equal(orderStands(mark,1500,{...now,withdrawals:2}),false);
 assert.equal(orderStands(mark,1500,{...now,scope:5}),false,"otra ficha");
 assert.equal(orderStands(mark,30000,now),false,"una llamada vieja no vale");
});
test("pedir lo mismo tras un «gracias» es una repetición; tras una orden nueva, no",()=>{
 const reserve=(ledger,turn,courtesySince)=>ledger.reserveOrder({turn,courtesySince,name:"create_reminder",args:{text:"Prueba"},patient:null,stale:false});
 const ledger=new TurnEffects();
 reserve(ledger,5).finish('{"saved":true}');
 assert.equal(reserve(ledger,6,5).reason,"same_turn_retry");
 assert.equal(reserve(ledger,8,7).blocked,undefined,"la orden del turno 7 es nueva");
 assert.ok(onlyCourtesy("Por favor, gracias"));
 for(const said of ["sí","otra vez","guárdala, por favor",""])assert.equal(onlyCourtesy(said),false,said);
});
test("la misma acción dos veces en una respuesta es una repetición aunque se oiga otra frase",()=>{
 const effects=new TurnEffects(),call={turn:4,name:"create_reminder",args:{text:"Prueba"},patient:null,stale:false,response:"r1"};
 effects.reserveOrder(call).finish('{"saved":true}');
 assert.equal(effects.reserveOrder({...call,turn:5}).reason,"same_turn_retry");
 // Otra respuesta, después de otra frase, es una orden nueva; y su repetición tampoco se escribe.
 assert.ok(effects.reserveOrder({...call,turn:5,response:"r2"}).finish);
 assert.equal(effects.reserveOrder({...call,turn:5}).reason,"same_turn_retry");
});

test("26-dic 18:43: la frase que continúa no anula un envío ya preparado; otro destinatario sí",()=>{
 const mark={turn:3,text:"Envía el consentimiento por corr",withdrawals:0,scope:1,at:0};
 const stands=(turns,tool="document_email")=>orderStands(mark,100,{heard:turns.map(([turn,text])=>({turn,text})),withdrawals:0,scope:1},tool);
 for(const tail of ["al paciente","para que lo firme","para que lo firme, por favor","a su correo","a la paciente para que lo revise"]){
  assert.equal(stands([[3,"Envía el consentimiento por correo"],[4,tail]]),true,tail);
  assert.equal(stands([[3,"Envía el consentimiento por correo "+tail]]),true,"misma frase: "+tail);
 }
 for(const tail of ["al paciente Pedro","a la mamá","a otro correo","mejor mañana","para","a las once"])
  assert.equal(stands([[4,tail]]),false,tail);
 assert.equal(stands([[4,"abre un poco para mirar"]]),true);
 // En un recordatorio la misma cola es parte de lo dictado.
 assert.equal(stands([[4,"al paciente"]],"create_reminder"),false);
 assert.equal(orderStands({...mark,text:"Recuérdame mañana"},100,{heard:[{turn:3,text:"Recuérdame mañana a las once"}],withdrawals:0,scope:1},"create_reminder"),false);
});
test("los trozos de una misma frase se guardan como una sola",()=>{
 const heard=[];
 for(const text of ["","Envía","Envíalo","Envíalo para"])rememberHeard(heard,2,text);
 rememberHeard(heard,3,"gracias");
 assert.deepEqual(heard,[{turn:2,text:"Envíalo para"},{turn:3,text:"gracias"}]);
});
