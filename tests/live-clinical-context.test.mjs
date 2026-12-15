import test from "node:test";
import assert from "node:assert/strict";
import {ClinicalContext,relativeDate} from "../lib/live-clinical-context.ts";
import {isFdiTooth} from "../lib/tooth-numbering.ts";
import {inEngine} from "../lib/niza-engines.ts";
const ctx=()=>{const c=new ClinicalContext();c.focus(7);return c};
const source={today:"2027-01-01",current:()=>true,read:async()=>{throw Error("lectura inesperada")},budgets:async()=>{throw Error("consulta inesperada")}};
const get=(c,intent,args={},src={},at=100)=>c.resolve({intent,patientId:7,...args},{...source,...src},at);
test("una sola herramienta operativa en los tres motores",()=>{
 for(const name of ["clinico","gestion","directo"])assert.ok(inEngine("resolve_clinical_context",name));
});
test("14 nacional y 1.4 FDI son referencias distintas",async()=>{
 const c=ctx();
 assert.equal((await get(c,"pieza",{tooth:"14"})).fdi,"2.6");
 assert.equal((await get(c,"misma_pieza")).chile,"14");
 for(const tooth of ["1,4","1.4","1 punto 4"])assert.equal((await get(c,"pieza",{tooth})).chile,"5");
 assert.equal((await get(c,"pieza",{tooth:"14",numbering:"fdi"})).fdi,"1.4");
 assert.equal((await get(c,"pieza",{tooth:"A"})).fdi,"5.5");
});
test("la contralateral conserva arcada y dentición en todas las piezas y no cambia el foco",async()=>{
 const c=ctx();
 for(let n=11;n<=85;n++)if(isFdiTooth(n)){
  c.remember(7,[{toothFDI:n,surface:"M"}],"prueba",0);
  const result=await get(c,"contralateral");
  assert.equal(result.toothFDI%10,n%10);
  assert.equal(Math.floor(result.toothFDI/20+0.5),Math.floor(n/20+0.5));
  assert.notEqual(result.toothFDI,n);
  assert.ok(isFdiTooth(result.toothFDI));assert.deepEqual(result.previousSurfaces,[]);
  assert.equal((await get(c,"misma_pieza")).toothFDI,n);
 }
});
test("agregar mesial y distal no replica la cara ni el tratamiento anteriores",async()=>{
 const c=ctx();c.remember(7,[{toothFDI:26,surface:"O",finding:"privado"}],"verificado",1);
 const r=await get(c,"misma_pieza",{surfaces:["mesial y distal"]});
 assert.deepEqual(r.surfaces,["M","D"]);assert.deepEqual(r.previousSurfaces,["O"]);
 assert.ok(!JSON.stringify(r).includes("privado"));
 assert.ok((await get(c,"misma_pieza",{surfaces:["inventada"]})).nextQuestion);
});
test("varias piezas, número inválido, cambio de ficha, salida y caducidad exigen aclaración",async()=>{
 const c=ctx();
 for(const how of ["varias","inválida","salida","cambio","caduca","olvidar"]){
  await get(c,"pieza",{tooth:"13"});
  if(how==="varias")c.remember(7,[{toothFDI:12},{toothFDI:22}],"prueba",100);
  if(how==="inválida")await get(c,"pieza",{tooth:"9.9"});
  if(how==="salida"){c.focus(undefined);c.focus(7)}
  if(how==="cambio"){c.focus(9);c.focus(7)}
  if(how==="olvidar")await get(c,"olvidar");
  assert.ok((await get(c,"misma_pieza",{},{},how==="caduca"?600100:101)).nextQuestion,how);
 }
});
for(const [base,n,unit,expected] of [["2026-12-15",50,"dias","2027-02-03"],["2027-01-31",1,"meses","2027-02-28"],["2028-01-31",1,"meses","2028-02-29"],["2026-12-30",2,"semanas","2027-01-13"],["2026-12-15",2,"meses","2027-02-15"],["2026-02-30",1,"dias",null],["2027-01-01",0,"dias",null]]){
 test("fecha relativa "+base+" "+n+" "+unit,()=>assert.equal(relativeDate(base,n,unit),expected));
}
test("ayer se consulta por fecha clínica y paciente, sin extraer números sueltos",async()=>{
 const note={clinicalDate:"2026-12-31",patientId:7,evolutionId:45,body:"50 días, 45 Ncm"};
 const c=ctx();
 const r=await get(c,"pieza_ayer",{},{read:async(name,args)=>{
  assert.equal(name,"find_evolutions_by_date");assert.deepEqual(args,{clinicalDate:note.clinicalDate,patientId:7});return {evolutions:[note]};
 }});
 assert.equal(r.evolutionId,45);assert.equal(r.toothFDI,undefined);
 for(const rows of [[],[note,note]])assert.ok((await get(c,"pieza_ayer",{},{read:async()=>({evolutions:rows})})).nextQuestion);
});
test("resolver última evolución solo devuelve la referencia de la ficha",async()=>{
 const c=ctx();const read=async()=>({patient:{id:7},evolutions:[{id:25,clinicalDate:"2026-12-30"}]});
 assert.equal((await get(c,"ultima_evolucion",{},{read})).evolutionId,25);
 assert.ok((await get(c,"ultima_evolucion",{},{read:async()=>({patient:{id:8},evolutions:[{id:7}]})})).blocked);
});
test("saldo se consulta cada vez, sin mezclar folios ni pacientes",async()=>{
 const c=ctx();let balance=900;
 const budgets=async id=>({ok:true,patientId:7,budgets:[{id:1,balance,paid:10},{id:2,balance:30,paid:40}].filter(b=>!id||b.id===id)});
 assert.ok((await get(c,"saldo",{},{budgets})).nextQuestion);
 assert.equal((await get(c,"saldo",{budgetId:1},{budgets})).balance,900);
 balance=300;assert.equal((await get(c,"saldo",{},{budgets})).balance,300);
 assert.ok((await get(c,"saldo",{},{budgets:async()=>{c.focus(8);c.focus(7);return budgets(1)}})).blocked);
});
