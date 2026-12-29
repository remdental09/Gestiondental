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
