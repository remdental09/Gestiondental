import assert from "node:assert/strict";
import test from "node:test";
import {checkUniversalCycle} from "../scripts/check-niza-universal.mjs";
import {TurnEffects,InterruptedEffects} from "../lib/niza-execution.ts";
import {NizaSpecialtyActions} from "../lib/live-specialty-actions.ts";
import {resultPhase} from "../lib/niza-task.ts";
import {chatOrder,closeDispatch} from "../lib/niza-dispatch.ts";
import {emptyEndo,newCase} from "../lib/endodontics.ts";

test("catálogo de diagnóstico completo en una sola pasada",()=>{
 const report=checkUniversalCycle();
 console.log(report);
 assert.ok(report.tools>=163&&report.writes>40&&report.drafts>10);
});
const check=(name,args,v)=>JSON.parse(closeDispatch(JSON.stringify(v),args.patientId,undefined,{name,args}));
test("un comprobante de otro destino no habilita éxito por voz, chat ni retorno del servidor",()=>{
 for(const [name,key] of [["move_app_appointment","appointmentId"],["delete_reminder","reminderId"],["edit_budget_draft","draftId"],
   ["manage_patient_finance","paymentId"],["remove_existing_evolution","evolutionId"],["save_clinical_review","reviewId"]]){
   const args={patientId:1,[key]:4},reply={patientId:1,[key]:5,saved:true,verified:true};
   const v=check(name,args,reply);
   assert.equal(v.reason,"target_mismatch",name);
   assert.ok(!v.saved&&!v.verified);
   assert.equal(resultPhase(200,reply,"/api/live/action",{name,args}),"uncertain");
   reply[key]=4;
   assert.deepEqual(check(name,args,reply),reply);
   assert.equal(resultPhase(200,reply,"/api/live/action",{name,args}),"verified");
 }
});
test("acuse simple, rechazo y relectura no se confunden",()=>{
 for(const name of ["manage_clinic_operations","rename_patient","create_appointment","manage_specialty_record","register_budget_payment"]){
   assert.equal(check(name,{}, {saved:true}).uncertain,true);
   assert.equal(check(name,{}, {saved:true,verified:true,partial:true}).verified,false);
   assert.equal(check(name,{}, {prepared:true,needsConfirmation:true}).uncertain,undefined);
   assert.equal(check(name,{}, {saved:true,verified:true}).verified,true);
 }
});
test("la reconexión mantiene la escritura en curso y libera un rechazo seguro",()=>{
 let now=0;
 const recovery=new InterruptedEffects(()=>now),call=()=>new TurnEffects(recovery).reserve(1,"create_reminder",{text:"A"},7);
 const pending=call();
 assert.ok(call().blocked);
 pending.finish('{"blocked":true,"executed":false,"verified":false}');
 const next=call();assert.ok(next.finish);
 next.finish('{"uncertain":true}');
 assert.ok(call().blocked);
 now+=120001;
 const newer=call();assert.ok(newer.finish);
 newer.finish('{"verified":true}');
 assert.ok(call().finish);
});
function fixture(){
 let n=0,writes=0;
 const data={...emptyEndo(),cases:[newCase("case-1",36,"2026-12-18")]};
 const run=new NizaSpecialtyActions(async(path,opts)=>{
   if(opts?.method&&opts.method!=="GET")writes++;
   if(path.startsWith("/api/niza/payment-adjustments"))return Response.json({patient:{id:7},budgets:[{id:8,balance:90000}]});
   return Response.json({data,patientId:7});
 },()=>"rev-"+(++n));
 return {run:(name,args)=>run.run(name,{patientId:7,...args},()=>true),writes:()=>writes};
}
test("corregir cuotas conserva monto, fecha y frecuencia. La versión anterior queda inutilizable",async()=>{
 const f=fixture(),name="manage_patient_finance";
 const a=await f.run(name,{action:"prepare",operation:"plan_installments",budgetId:8,changes:{installmentCount:2,firstDueOn:"2030-01-01",frequency:"monthly"}});
 assert.ok(a.reviewId,JSON.stringify(a));
 const b=await f.run(name,{action:"prepare",reviewId:a.reviewId,changes:{installmentCount:3}});
 assert.ok(b.reviewId,JSON.stringify(b));assert.notEqual(a.reviewId,b.reviewId);
 assert.match(b.summary,/3 cuotas/);assert.match(b.summary,/90000/);assert.match(b.summary,/2030-01-01/);
 assert.ok((await f.run(name,{action:"apply",reviewId:a.reviewId})).error);
 assert.ok((await f.run(name,{action:"apply",reviewId:b.reviewId})).question);
 assert.ok((await f.run(name,{action:"apply",reviewId:b.reviewId,changes:{installmentCount:4}})).error);
 assert.equal(f.writes(),0);
});
test("corregir una sesión conserva los otros campos y nunca cambia de caso",async()=>{
 const f=fixture(),name="manage_specialty_record",base={action:"prepare",specialty:"endodoncia"};
 const a=await f.run(name,{...base,operation:"add_session",recordId:"case-1",changes:{date:"2026-12-18",steps:["Anestesia"],notes:"A"}});
 assert.ok(a.reviewId,JSON.stringify(a));
 const b=await f.run(name,{...base,reviewId:a.reviewId,changes:{notes:"B"}});
 assert.ok(b.reviewId,JSON.stringify(b));assert.match(b.lines.join(" "),/Anestesia/);
 assert.ok((await f.run(name,{...base,reviewId:b.reviewId,recordId:"case-2",changes:{notes:"C"}})).error);
 assert.equal(f.writes(),0);
});

test("la consulta financiera no devuelve datos ni prepara cuotas de otra ficha",async()=>{
 const engine=new NizaSpecialtyActions(async()=>Response.json({patient:{id:8,name:"Otra"},budgets:[{id:9,balance:1000}]}));
 for(const action of ["list","prepare"]){
   const reply=await engine.run("manage_patient_finance",{action,patientId:7,operation:"plan_installments",budgetId:9,
     changes:{installmentCount:2,firstDueOn:"2030-01-01",frequency:"monthly"}},()=>true);
   assert.ok(reply.error);
   assert.equal(reply.reviewId,undefined);
   assert.ok(!JSON.stringify(reply).includes("Otra"));
 }
});

test("la clasificación se decide con los argumentos efectivos, sin prestar autorizaciones",()=>{
 for(const [name,args] of [["make_budget",{save:true}],["fill_clinical_document",{email:true}],["manage_clinic_operations",{action:"apply"}],["save_budget_draft",{}]]){
   const input={...args,confirmationId:"sin-pregunta"};
   assert.equal(chatOrder(name,input,false),input);
 }
 const query={list:true,confirmationId:"inexistente"};
 assert.deepEqual(chatOrder("fill_clinical_document",query,false),{list:true});
 assert.deepEqual(chatOrder("show_app",query,true),query);
});
