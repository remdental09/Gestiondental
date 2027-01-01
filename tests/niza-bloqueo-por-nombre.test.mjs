// 29-dic-2026, 22:01, chat escrito: «Quita el de año nuevo y deja el de feliz año nuevo» se bloqueó con dos bloqueos ese día.
import test from "node:test";
import assert from "node:assert/strict";
import {ListedDayUnlock} from "../lib/niza-dia-agenda.ts";
import {proposedUnlock} from "../lib/niza-named-block.ts";
const today="2026-12-29",day="2027-01-01";
const block=(id,reason,extra={})=>({id,day,start:"08:00",end:"20:00",reason,repeat:"none",boxName:"Profesional: Prueba",revision:"r"+id,professionalId:7,...extra});
const two=[block(1,"Año Nuevo"),block(2,"feliz año nuevo")];
const asked="Aparecen dos bloqueos: «Año Nuevo» y «feliz año nuevo». ¿Quieres que quite el de «Año Nuevo» y deje el de «feliz año nuevo»?";
const run=(text,{blocks=two,args={},ctx={},reread=true}={})=>{
  const l=new ListedDayUnlock(),first={turn:1,scope:1,patient:null},now={turn:2,scope:1,patient:null,...ctx};
  l.listed({from:day,to:day},{blocks,total:blocks.length,nextOffset:null},first,1000);
  const call={removeScope:"single",day,...args};
  let plan=l.plan(call,text,now,today,2000);
  if(reread&&plan.reason==="unlock_turn"){
    const look=l.lookup(call,text,now,today,2000);
    if(!look)return plan.reason;
    assert.deepEqual(look.query,{from:day,to:day});
    l.listed(look.query,{blocks,total:blocks.length,nextOffset:null},now,2100);
    plan=l.plan(call,text,now,today,2200);
  }
  return plan.args?.blockId??plan.reason;
};
test("se quita el bloqueo nombrado por su motivo, aunque un nombre contenga al otro",()=>{
  for(const [text,id] of [["Quita el de año nuevo y deja el de feliz año nuevo",1],["Quita el de feliz año nuevo",2],["Deja el de feliz año nuevo y quita el de año nuevo",1],
    ["Elimina «Año Nuevo»",1],["Sí, quita el de año nuevo",1],["¿Puedes quitar el de feliz año nuevo?",2],["Saca el de año nuevo por favor",1],
    ["Quita el bloqueo de año nuevo y deja el de feliz año nuevo",1],["Quita el de año nuevo del 1 de enero",1],["Quita el de año nuevo del día primero de enero",1]])
    assert.equal(run(text),id,text);
});
test("un «sí» o el nombre solo contestan a lo que Niza acaba de preguntar",()=>{
  assert.equal(run("Sí",{ctx:{asked}}),1);
  assert.equal(run("Sí, por favor",{ctx:{asked}}),1);
  assert.equal(run("el de feliz año nuevo",{ctx:{asked}}),2,"lo que escribe el profesional manda sobre la propuesta");
  assert.equal(run("Desbloquea el 1 de enero",{ctx:{latest:"el de año nuevo",since:1}}),1,"por voz, el nombre completa la orden vigente");
  assert.equal(typeof run("Sí"),"string");
  assert.equal(typeof run("el de año nuevo"),"string");
  assert.equal(typeof run("Sí",{ctx:{asked:"Aparecen dos bloqueos. ¿Cuál quieres quitar?"}}),"string");
  assert.equal(typeof run("Sí",{ctx:{asked:"¿Quieres que quite el bloqueo del 2 de enero?"}}),"string");
  assert.equal(run("Sí",{blocks:[two[0]],ctx:{asked:"¿Quieres que quite el bloqueo del 1 de enero?"}}),1);
  assert.equal(proposedUnlock("Listo. ¿Quieres que lo bloquee?"),undefined);
});
test("una negativa, una corrección, otra fecha, un tramo u otro bloqueo no liberan nada",()=>{
  for(const text of ["No quites el de año nuevo","No quites el de año nuevo, quita el de feliz año nuevo","Quita el de año nuevo, no, el de feliz año nuevo","Quita el de año nuevo, mejor el de feliz año nuevo","Quita el de año nuevo y el de feliz año nuevo",
    "Quita el de navidad","Quita el de año nuevo del 2 de enero","Quita el de año nuevo de 10 a 12","Quita el de año nuevo desde las 15","Si no viene nadie quita el de año nuevo",
    "Recuérdame quitar el de año nuevo","¿Quién quitó el de año nuevo?","No","No, deja los dos","Deja el de año nuevo","Quita el de año nuevo pero espera"]){
    assert.equal(typeof run(text),"string",text);
    if(text.startsWith("No"))assert.equal(typeof run(text,{ctx:{asked}}),"string",text);
  }
  for(const part of ["de 10:00 a 12:00","de 8:00 a 12:00","de 10 a 12","de diez a doce","de una a dos","entre las 10 y las 12","a las 10","el mediodía","media jornada","las primeras horas","de 1 a 1"]){
    assert.equal(typeof run("Quita el de año nuevo "+part),"string",part);
    assert.equal(typeof run("Quita el bloqueo de año nuevo "+part),"string",part);
    assert.equal(typeof run("Desbloquea el 1 de enero",{ctx:{latest:"el de año nuevo "+part,since:1}}),"string",part);
    assert.equal(typeof run("Sí",{ctx:{asked:"¿Quieres que quite el de «Año Nuevo» "+part+"?"}}),"string",part);
  }
  assert.equal(run("Quita el de año nuevo de 08:00 a 20:00"),1,"el horario completo");
  assert.equal(run("Sí",{ctx:{asked:"¿Quieres que quite el bloqueo «Año Nuevo» del 1 de enero, de 8 a 20?"}}),1);
  assert.equal(run("Quita el de año nuevo",{args:{blockId:2}}),"unlock_identity","Niza eligió otro");
  assert.equal(typeof run("Quita el de año nuevo",{blocks:[block(1,"Año nuevo"),block(3,"año nuevo")]}),"string","dos con el mismo nombre");
  assert.equal(run("Quita el de año nuevo",{ctx:{scope:2}})===1,false);
});
