import test from "node:test";
import assert from "node:assert/strict";
import {append,view,action,readRuns,compare,limit} from "../lib/niza-demonstration.ts";
const run=(...codes)=>({actor:"Niza",at:1,partial:false,steps:codes.map((code,ms)=>({code,ms}))});
test("Alinea una omisión y una repetición",()=>{
 const ref=run("Inicio","Agenda","Presupuestos","Agenda");
 const other=run("Inicio","Presupuestos","Presupuestos","Agenda");
 assert.deepEqual(compare(ref,other).map(r=>[r.left?.code,r.right?.code]),[["Inicio","Inicio"],["Agenda",undefined],["Presupuestos","Presupuestos"],[undefined,"Presupuestos"],["Agenda","Agenda"]]);
});
test("Ruta directa y navegación manual",()=>{
 const x=run("Inicio","Clic","Agenda"), y=run("Inicio","Agenda");
 assert.equal(compare(x,y).length,2);
 assert.equal(compare(x,y,true).length,3);
 assert.equal(compare(y,x,true)[1].left,undefined);
});
test("No almacena contenido libre ni acepta pasos manipulados",()=>{
 const x=run("Agenda");append(x,"arbitrario",2);
 assert.equal(action("arbitrario"),"Clic");assert.equal(view("Ficha clínica","arbitrario"),"Ficha clínica");
 assert.deepEqual(readRuns(JSON.stringify([{...x,extra:1},run("arbitrario"),{...x,actor:"otro"}])),[run("Agenda")]);
 assert.deepEqual(readRuns("["),[]);
});
test("Acota pasos y agrupa desplazamientos",()=>{
 const x=run();append(x,"Desplazamiento",0);append(x,"Desplazamiento",1);assert.equal(x.steps.length,1);
 for(let i=0;i<300;i++)append(x,"Clic",i+1);
 assert.equal(x.steps.length,limit);
});
