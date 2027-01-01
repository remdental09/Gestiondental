import test from "node:test";
import assert from "node:assert/strict";
import {ListedDayUnlock,ordersDayUnlock} from "../lib/niza-dia-agenda.ts";
import {nizaInstructions} from "../lib/niza-instructions.ts";
const today="2026-12-29",day="2026-12-30",ctx={scope:2,turn:5,patient:12};
const row={id:8,revision:"vigente",boxName:"Box A",start:"00:00",end:"24:00",day,repeat:"none",until:null,reason:"Cierre original"};
const args={blockId:8,revision:"vigente",removeScope:"single",day};
function listed(blocks=[row],more={},q={from:day,to:day}){
  const list=new ListedDayUnlock();
  list.listed(q,{blocks,total:blocks.length,...more},ctx,0);
  return list;
}
const take=(list,patch={},text="Desbloquea mañana",context=ctx,at=22000)=>list.take({...args,...patch},text,context,today,at);
test("d14a972c · lectura y orden 22 s después, sin segundo sí ni un motivo nuevo",()=>{
  for(const text of ["Desbloquea mañana","Desbloquea el día 30","Niza, desbloquéalo","Libera la agenda del 30 de diciembre","Quiero que desbloquees mañana","Por razones técnicas, desbloquea ese día","Desbloquea el día por una cita que se canceló","Desbloquea mañana por la reunión del viernes","Desbloquea la agenda porque no voy a viajar el viernes","Quita el bloqueo por motivos personales","¿Puedes desbloquear ese día?"]){
    const list=listed();
    const result=take(list,{reason:"Otro motivo"},text);
    assert.deepEqual(result.args,{...args,start:"00:00",end:"24:00",repeat:"none",boxName:"Box A",reason:row.reason},text);
    assert.ok(take(list).blocked);
  }
});
test("d14a972c · una negativa, una consulta o cambiar el destino detienen la orden",()=>{
  for(const text of ["","Sí","No, detente","No quiero desbloquear","No lo desbloquees","¿Cómo desbloqueo la agenda?","¿Cómo se desbloquea el día?","¿Desbloquea la agenda?","Desbloquea hoy y mañana","¿Puedo desbloquear mañana?","Desbloquea la cuenta","Desbloquea el día si no hay pacientes","Desbloquea el día, mejor no","Desbloquea el día porque puedo atender, no lo hagas","Desbloquea hoy","Desbloquea el 31 de diciembre","Desbloquea el día 2","Desbloquea el Box B","Desbloquea solo la mañana","Desbloquea la tarde","Desbloquea medio día","Desbloquea de diez a doce","Desbloquea el día porque puedo, no","Desbloquea de 10:00 a 12:00","Desbloquea toda la serie"]){
    assert.ok(take(listed(),{},text).blocked,text);
  }
  for(const patch of [{answer:"Sí"},{confirmationId:"ajeno"},{blockId:9},{revision:"otra"},{boxName:"Box B"},{start:"09:00"},{repeat:"weekly"},{day:today},{occurrenceDay:day},{removeScope:"series"}])
    assert.ok(take(listed(),patch).blocked,JSON.stringify(patch));
  for(const patch of [{turn:6},{scope:3},{patient:4}])assert.ok(take(listed(),{},undefined,{...ctx,...patch}).blocked);
  assert.ok(take(listed(),{},undefined,ctx,60001).blocked);
});
test("una instancia semanal conserva el inicio de la serie y retira solo el día pedido",()=>{
  const b={...row,day:"2026-12-23",repeat:"weekly",until:"2027-01-31"};
  const patch={day:b.day,removeScope:"occurrence",occurrenceDay:day};
  const result=take(listed([b]),patch);
  assert.equal(result.args.day,b.day);
  assert.equal(result.args.occurrenceDay,day);
  assert.equal(result.args.removeScope,"occurrence");
  assert.ok(take(listed([{...b,excludedDays:[day]}]),patch).blocked);
  assert.ok(take(listed([b]),{...patch,occurrenceDay:"2026-12-31"}).blocked);
  assert.ok(take(listed([b]),{...patch,removeScope:"series"}).blocked);
});
test("no se elige por el ID enviado por el modelo entre dos boxes ni en una página parcial",()=>{
  const both=[row,{...row,id:9,boxName:"Box B"}];
  assert.ok(take(listed(both)).blocked);
  assert.ok(take(listed(both),{},"Desbloquea el día del Box B").blocked);
  assert.equal(take(listed(both),{},"Desbloquea el día del Box A").args.blockId,8);
  for(const list of [new ListedDayUnlock(),listed([]),listed([row],{truncated:true}),listed([row],{total:2}),listed([row],{nextOffset:8})])
    assert.ok(take(list).blocked);
});
test("el motor de gestión distingue liberar un día de retirar una serie",()=>{
  for(const mode of ["voice","text"]){
    const instructions=nizaInstructions("gestion",{mode},"martes 29 de diciembre de 2026");
    assert.match(instructions,/sin pedir motivo, datos técnicos ni confirmación/);
    assert.match(instructions,/Solo series requiere orden y confirmación/);
  }
  assert.ok(!ordersDayUnlock("Desbloquea ayer","2026-12-28",today));
});

test("una corrección tras el motivo detiene la escritura, aunque el día inicial coincidiera",()=>{
  for(const text of [
    "Desbloquea mañana porque no viajo, mejor pasado mañana",
    "Desbloquea mañana porque se canceló, perdón, el jueves",
    "Desbloquea mañana porque no viajo, pero solo la mañana",
    "Desbloquea el 30 porque puedo, en realidad el 31",
    "Desbloquea mañana porque no viajo, solo de 10:00 a 11:00",
    "Desbloquea el día por motivos técnicos, cambia al Box B",
    "Desbloquea el 30 por motivos técnicos, no el 30 sino el 31",
    "Desbloquea mañana porque no viajo, quita toda la serie",
    "Desbloquea mañana porque no viajo, desbloquea el viernes"
  ])assert.ok(take(listed(),{},text).blocked,text);
  for(const text of ["Desbloquea mañana porque me siento mejor","Desbloquea mañana por la reunión del 31/12"])
    assert.ok(take(listed(),{},text).args,text);
});
test("una fecha numérica se coteja íntegra, incluso sin año y en el cambio de año",()=>{
  for(const text of ["Desbloquea el 31/12","Desbloquea 30/11","Desbloquea 31-12","Desbloquea 31.12","Desbloquea 31/02","Desbloquea 30/12/27","Desbloquea el 30/12/2027","Desbloquea 30/12 y 31/12"])
    assert.ok(take(listed(),{},text).blocked,text);
  for(const text of ["Desbloquea el 30/12","Desbloquea el 30-12","Desbloquea 30.12","Desbloquea el 30/12/2026","Desbloquea 2026-12-30"])
    assert.equal(take(listed(),{},text).args?.day,day,text);
  assert.ok(ordersDayUnlock("Desbloquea el 2/1","2027-01-02",today));
  assert.ok(!ordersDayUnlock("Desbloquea el 2/1","2028-01-02",today));
});

test("voz y chat reciben la pregunta solo después de la operación verificada",async()=>{
  const {optionalAgendaReason,checkedUnlock}=await import("../lib/niza-dia-agenda.ts");
  const question="¿Quiere agregar un motivo?";
  for(const [engine,mode] of [["gestion","manos"],["gestion","pantalla"],["todos","pantalla"]]){
    const rules=nizaInstructions(engine,{mode},"");
    assert.ok(rules.includes(question));
    assert.match(rules,/no insistas ni dejes tareas pendientes/);
  }
  const created={saved:true,verified:true,block:{id:8,reason:"Bloqueado"}};
  const removed={saved:true,verified:true,removed:true,blockId:8};
  for(const [name,receipt] of [["create_agenda_block",created],["remove_agenda_block",checkedUnlock(args,removed)]]){
    assert.deepEqual(optionalAgendaReason(name,receipt),{...receipt,optionalReasonQuestion:question});
    for(const value of [null,{}, {needsVoiceConfirmation:true},{...receipt,verified:false},{...receipt,saved:false},{...receipt,error:"error"}])
      assert.equal(optionalAgendaReason(name,value),value);
  }
  assert.ok(!optionalAgendaReason("create_agenda_block",{...created,block:row}).optionalReasonQuestion);
  assert.ok(!optionalAgendaReason("remove_agenda_block",checkedUnlock(args,{...removed,blockId:9})).optionalReasonQuestion);
  assert.equal(optionalAgendaReason("preview_agenda_block",created),created);
});
