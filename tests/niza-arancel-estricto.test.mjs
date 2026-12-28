import test from "node:test";
import assert from "node:assert/strict";
import {assignedTariff,applyOneStep} from "../lib/budget-one-step.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";
const custom={key:"custom:8",label:"Profilaxis",original:"Profilaxis",price:34000,unit:"sesión",group:"General",favorite:false};
const catalog={...custom,key:"catalog:5003001",price:50000,favorite:true};
const plan=(treatment,tariffs,price)=>applyOneStep([], [{treatment,price}],{tariffs,requireTariff:true,numbering:"fdi"});
test("Solo una prestación del arancel activo, sin sustituciones aproximadas",()=>{
 for(const [label,rows] of [["Otro",[]],["Profilaxis inventada",[custom]],["Profilaxis",[custom,{...custom,key:"custom:9"}]]]){
  const r=plan(label,rows,"80 mil");assert.equal(r.items.length,0);assert.ok(r.problems.length);
 }
});
test("Respeta la propia aunque haya otra favorita y conserva el valor pendiente",()=>{
 assert.equal(assignedTariff("Otro tratamiento",[custom],custom.key),undefined);
 const a=plan("profilaxis",[catalog,custom]);assert.equal(a.items[0].amount,34000);assert.equal(a.items[0].customTariffId,8);
 assert.equal(plan("profilaxis",[catalog,{...custom,price:null}]).items[0].amount,0);
 assert.equal(plan("profilaxis",[catalog]).items[0].amount,50000);
 assert.equal(plan("profilaxis",[custom],"60 mil").items[0].amount,60000);
});
test("El solape posterior a un rescate terminado no descarta lo aceptado",async()=>{
 let now=100,stamp,release;const events=[];
 const r=new TranscriptRecovery({scope:()=>"scope",now:()=>now,stamp:()=>stamp,valid:()=>true,newVoice(){},suspendAuthority(){},observe:s=>events.push(s),observeOverlap:s=>events.push(s),transcribe:async()=>await new Promise(resolve=>{release=resolve}),accept:()=>true});
 const frames=(n,v=false,i=true)=>{for(let j=0;j<n;j++){now+=50;r.frame(new Int16Array(800),v,i)}};
 frames(6);frames(8,true);stamp={turn:1,partial:"Leer arancel",scope:"scope"};r.partial(stamp);frames(30);
 release("Leer arancel");await new Promise(resolve=>setImmediate(resolve));frames(2,true,false);
 assert.ok(events.includes("recovered"));assert.ok(!events.includes("discarded"));r.cancel();
});
import {discreetBudgetOutput,dictatedAmount} from "../lib/niza-budget-discretion.ts";
test("El canal de voz conserva el estado, piezas y permisos sin revelar importes",()=>{
 const base={arguments:{draftIds:["abde-123456-34567-cccc"]},draftId:"draft-12345678",revision:"1234567",confirmationId:"c-345678",summary:"Profilaxis $34.000. Total $34.000",rows:[{treatment:"Profilaxis",where:"FDI 3.6",amount:34000},{treatment:"Control",amount:null}],results:[{key:"custom:88000",price:34000}],state:{text:"treinta y cuatro mil"},totals:{total:34000},question:"¿Dejo el control sin valor (en tu arancel: Control $39.000)?",message:"Total 34 mil pesos"};
 assert.doesNotMatch(discreetBudgetOutput(JSON.stringify({message:"cuarenta y cinco mil pesos"})),/cuarenta|cinco/);
 assert.equal(dictatedAmount(5003001,"Agrega prestación 5003001"),false);
 assert.equal(dictatedAmount(45000,"No lo cambies a 45 mil"),false);
 const out=discreetBudgetOutput(JSON.stringify(base)), result=JSON.parse(out);
 assert.doesNotMatch(out,/34[.]?000|39[.]?000|34 mil|treinta y cuatro/);
 assert.match(result.summary,/FDI 3.6, con valor asignado/);assert.match(result.summary,/valor pendiente/);
 assert.equal(result.results[0].key,"custom:88000");assert.equal(result.confirmationId,base.confirmationId);
 assert.deepEqual(result.arguments,base.arguments);
 assert.equal(result.revision,base.revision);assert.equal(result.totals,undefined);
 assert.equal(dictatedAmount("85000","resina por 85 mil"),true);
 assert.equal(dictatedAmount("65 mil","agrega exodoncia 3.6"),false);
});
