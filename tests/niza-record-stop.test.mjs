import test from "node:test";
import assert from "node:assert/strict";
import { OrderAfterStop, resumesWork } from "../lib/live-order-resume.ts";
import { LiveStopLedger } from "../lib/live-stop-ledger.ts";
import { uniqueRecordId, recordArguments, parseLiveNavigation } from "../lib/live-navigation.ts";

const open = "open_patient_record";
const hit = {foundInApp:true, matchCount:1, needsClarification:false, matches:[{id:731}]};

for (const phrase of ["Ábrela, por favor", "Niza, abre la ficha", "¿Puedes abrirla?", "Quiero que abras su ficha", "Muéstramela en pantalla"]) {
  test("Nueva instrucción tras la pausa: " + phrase, () => {
    const ledger = new LiveStopLedger(), order = new OrderAfterStop();
    ledger.queued("vieja",open);
    ledger.stop(); order.stop();
    assert.equal(ledger.blocks("buscar","read","find_patient"),false);
    const id = uniqueRecordId(hit);
    assert.equal(id,731);
    order.heard(phrase.slice(0,3),3000);
    order.heard(phrase.slice(3),3200);
    ledger.queued("nueva",open);
    assert.equal(order.mayBelong(2900),false);
    assert.equal(order.mayBelong(3300),true);
    assert.equal(order.ready(3300),false);
    assert.equal(ledger.blocks("nueva","navigate",open),true);
    if(order.ready(4200)) { order.resume(); ledger.newOrder(); }
    ledger.release("nueva");
    assert.equal(ledger.blocks("vieja","navigate",open),true);
    assert.equal(ledger.blocks("nueva","navigate",open),false);
    const target=parseLiveNavigation(open,recordArguments({},id),"2026-12-24");
    assert.deepEqual(target,{kind:"patient",patientId:731,tab:"evoluciones"});
  });
}

test("No reanudar ante conversación, negación, otra pausa o una frase anterior",()=>{
  for(const text of ["detente","no la abras","no puedes abrirla","espera","sí","la ficha","ella quiere abrirla","ábrela después","muéstramela pero espera"])
    assert.equal(resumesWork(text),false,text);
  const order=new OrderAfterStop();
  order.heard("Niza",1000); order.stop(); order.heard(" ábrela por favor",1300);
  assert.equal(order.ready(3000),false);
});

test("Sin identificación inequívoca no hay destino implícito",()=>{
  for(const result of [undefined,{...hit,needsClarification:true},{...hit,matchCount:2},{...hit,matches:[]}])
    assert.equal(parseLiveNavigation(open,recordArguments({},uniqueRecordId(result)),"2026-12-24"),null);
});

test("El diagnóstico distingue la primera causa de la pausa de la cola cancelada",()=>{
  const ledger = new LiveStopLedger();
  for(const source of ["stop_voice","stop_chat","stop_tool","stop_pointer","stop_wheel","stop_key","stop_button","stop_escape"]){
    ledger.stop(source);
    ledger.stop("stop_tool");
    assert.equal(ledger.stopSource,source);
    ledger.newOrder();
    assert.equal(ledger.stopSource,"stop_queue");
  }
});
