import test from "node:test";
import assert from "node:assert/strict";
import {changesOrder,onlyCourtesy,orderStands} from "../lib/niza-order-hold.ts";
import {TurnEffects} from "../lib/niza-execution.ts";

test("lo que se oye después de una orden no la anula, salvo una negativa, una corrección o un dato que la cambia",()=>{
 for(const said of ["por favor","gracias","muchas gracias","abre un poco más la boca","abre la agenda","a ver","de acuerdo","mmm","por",""])
  assert.equal(changesOrder(said),false,said);
 for(const said of ["no","no la guardes","espera","pero agrega otra caja","a las once","con dos cajas","mejor el martes","el de Ana","para mañana","detente","anúlala","a Pedro"])
  assert.equal(changesOrder(said),true,said);
});
test("la orden se compara con el momento en que Niza empezó a responder",()=>{
 const mark={changes:2,withdrawals:1,scope:4,at:1000};
 const now={changes:2,withdrawals:1,scope:4};
 assert.equal(orderStands(mark,1500,now),true);
 assert.equal(orderStands(mark,1500,{...now,changes:3}),false);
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
