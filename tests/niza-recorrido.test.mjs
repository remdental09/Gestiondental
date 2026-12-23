import test from "node:test";
import assert from "node:assert/strict";
import { desktopPlan, destination, openTaskModule, TaskMemory } from "../lib/niza-desktop-task.ts";
import { executeTaskRow, parseTaskRows } from "../lib/live-task-sequence.ts";

test("recorrido sin voz interpreta hasta 48 órdenes completas sin aceptar escrituras ni mezclar fichas", () => {
  const rows = desktopPlan("Abre Evoluciones y luego abre Presupuestos y abre Pagos", 7);
  assert.deepEqual(rows.map(x => destination(x.en, 7).tab), ["evoluciones","presupuestos","pagos"]);
  assert.deepEqual(desktopPlan("Ve a Agenda\nMuestra Hoy\nComprueba Hoy").map(x => x.accion), ["abrir","mostrar","comprobar"]);
  assert.equal(destination("Pagos").kind,"section");
  assert.equal(destination("Pagos",7).patientId,7);
  assert.equal(desktopPlan(Array(48).fill("abre Agenda").join("\n")).length,48);
  for(const order of ["abre Agenda\nGuardar", "abre Configuración", "Abre Agenda y borra todo", Array(49).fill("abre Inicio").join("\n")])
    assert.equal(typeof desktopPlan(order),"string");
  assert.equal(typeof desktopPlan("abre Agenda",7),"string");
  assert.equal(typeof parseTaskRows([{accion:"abrir",en:"Pagos",valor:"texto"}]),"string");
});

test("abre una vez y espera la pestaña concreta, sin inferir éxito del permiso",async()=>{
  let count=0, ticks=0, patientId=7;
  const access={screen:()=>({patientId,tab:ticks>=4?"Pagos":"Evoluciones"}),navigate:()=>{count++;return {shown:true}},blocked:()=>false};
  const open=()=>openTaskModule(destination("Pagos",7),access,()=>true,async()=>{ticks++});
  assert.ok((await open()).verified);
  assert.equal(ticks,4);
  await open();
  assert.equal(count,1);
  patientId=9;
  assert.equal((await open()).done,false);
  access.blocked=()=>true;
  const before=count;
  assert.equal((await open()).done,false);
  assert.equal(count,before);
});

test("continuación de un uso, ligada al espacio, paciente y vista y sin escrituras pendientes",()=>{
  const memory=new TaskMemory(), rows=desktopPlan("Abre Evoluciones\nAbre Pagos",7);
  const pause=()=>memory.pause("A",7,"Evoluciones",1,rows);
  const id=pause();
  assert.equal(memory.take(id,"A",7,"Evoluciones").next,1);
  assert.equal(memory.take(id,"A",7,"Evoluciones"),undefined);
  for (const args of [["B",7,"Evoluciones"],["A",9,"Evoluciones"],["A",7,"Pagos"]])
    assert.equal(memory.take(pause(),...args),undefined);
  assert.equal(memory.pause("A",7,"Evoluciones",1,[...rows,{accion:"pulsar"}]),undefined);
  const expired=pause(), now=Date.now;
  try { Date.now=()=>now()+601000;assert.equal(memory.take(expired,"A",7,"Evoluciones"),undefined); }
  finally { Date.now=now; }
});

test("una lectura fallida y otra tapada se recuperan sin duplicar el clic",async()=>{
  let clicks=0, reads=0;
  const [row]=parseTaskRows([{accion:"pulsar",en:"Vista",esperado:"Total"}]);
  const result=await executeTaskRow(row,false,async name=>{
    if(name==="click"){clicks++;return {done:true}}
    if(++reads===1)throw Error("transitorio");
    return {done:true,verified:true,onScreen:reads===3};
  },()=>true,async()=>{});
  assert.equal(result.done,true);assert.equal(clicks,1);assert.equal(reads,3);
});
