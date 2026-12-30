import test from "node:test";
import assert from "node:assert/strict";
import {OrderAfterStop,resumesWork,ORDER_SETTLE_MS} from "../lib/live-order-resume.ts";
import {LiveStopLedger} from "../lib/live-stop-ledger.ts";

// Solo metadatos del recorrido 0a775019 del 30 de diciembre en iPhone.
// El audio no quedó disponible. Las palabras de entrada son de laboratorio.
test("0a775019 · una pausa, dos consultas y dos preparaciones, tres escrituras bloqueadas sin orden posterior",()=>{
 const ledger=new LiveStopLedger();
 ledger.stop("stop_button");
 for(const [at,tool,kind] of [
   [3,"list_agenda_blocks","read"],[14,"preview_agenda_block","read"],
   [21,"create_agenda_block","write"],[35,"create_agenda_block","write"],
   [64,"list_agenda_blocks","read"],[67,"preview_agenda_block","read"],[72,"create_agenda_block","write"]
 ]){
   const id=String(at);
   ledger.queued(id,tool);
   assert.equal(ledger.blocks(id,kind,tool),kind==="write");
   if(kind==="write")ledger.skipped(id);else ledger.started(id);
 }
 assert.equal(ledger.stopped,true);
});

const orders=["¿Me bloqueas el viernes?","Necesito bloquear mañana","Desbloquear el lunes","Bloquea el viernes","Bloquea el día de mañana","Desbloquea ese día","Libérame el lunes",
 "Necesito que me desbloquees mañana","Bloquea el 7 de julio de 2099 de 10 a 11","Niza, ¿puedes exportarlo?",
 "Abre la sala de espera","Muéstrame la cartola","Digitaliza la receta","Anula el último abono",
 "Guarda la evolución","Marca la 2.6","Envía el presupuesto","Reagenda a las diez","Firma el documento",
 "Consulta inventario","Actualiza el arancel","Prepara otra orden","Amplía la imagen","Niza, continúa"];
test("Orden nueva por voz parcial, final y chat sin exigir el nombre del módulo",()=>{
 for(const text of orders){
  assert.equal(resumesWork(text),true,text);
  for(const final of [true,false]){
   const order=new OrderAfterStop(),ledger=new LiveStopLedger();
   ledger.stop("stop_button");order.stop();order.beginPhrase();
   order.heard(text.slice(0,3),200);order.heard(text.slice(3),260);
   if(final)order.complete(text,300);
   assert.ok(order.mayBelong(310));
   assert.equal(order.ready(330),false);
   ledger.queued("first","create_agenda_block",310);
   assert.ok(order.readyForCall(300+ORDER_SETTLE_MS,ledger.takeover),text);
   ledger.newOrder(1300,order.phraseStart);order.resume();
   ledger.release("first");
   assert.equal(ledger.blocks("first","write","create_agenda_block"),false);
  }
 }
});
test("Sin pedido o con retiro, incluso final corregido, se respeta la pausa",()=>{
 for(const text of ["No","Niza","Gracias","Sí","El viernes","La agenda","Abre la boca","Quiero comer","Silla de la paciente","Abre la boca un poco",
  "Bloquea el viernes si hay tiempo","Quizás bloquea mañana","Si puedes bloquea mañana","Bloquea el viernes, olvídalo",
  "La paciente dice que abra la ficha","No bloquees","Bloquea el lunes, no","Cuando puedas guarda la receta","Espera"]){
  assert.equal(resumesWork(text),false,text);
  const order=new OrderAfterStop();order.stop();order.beginPhrase();order.heard("Bloquea mañana",100);
  order.complete(text,450);
  assert.equal(order.ready(2000),false,text);
 }
});
test("Un fragmento retrasado del mismo turno identificado no cuenta como orden nueva",()=>{
 const order=new OrderAfterStop();
 order.heard("Niza",100,true);order.stop();
 order.heard("Bloquea mañana",3000,true);
 assert.equal(order.ready(4000),false);
 order.beginPhrase();order.heard("Bloquea mañana",4100,true);
 assert.equal(order.ready(5200),true);
});
