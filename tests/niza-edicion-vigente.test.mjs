import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {LiveInputTurns} from "../lib/live-transcript-turn.ts";
import {technicalFailure} from "../lib/niza-operation-client.ts";
import {ListedDayUnlock,checkedUnlock,ordersDayUnlock} from "../lib/niza-dia-agenda.ts";
import {tools,signals,cause} from "../lib/niza-operations.ts";
import {dispatchPlan} from "../lib/niza-dispatch.ts";
import {TurnEffects} from "../lib/niza-execution.ts";
import {PatientTasks} from "../lib/live-patient-sequence.ts";
import {ClinicalVisit} from "../lib/live-clinical-visit.ts";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {runCausalLab} from "../lib/niza-causal-lab.ts";
const traces=JSON.parse(readFileSync(new URL("./fixtures/niza-edicion-29.json",import.meta.url)));
const ctx={scope:1,turn:2,patient:4},day="2026-12-30",today="2026-12-29",args={day,removeScope:"single"};
const row={id:10,day,reason:"Original de prueba",start:"08:00",end:"19:00",repeat:"none",revision:"v1",boxName:"Box A"};
function listed(blocks=[row],extra={}){
 const list=new ListedDayUnlock();
 list.listed({from:day,to:day},{total:blocks.length,blocks,...extra},ctx,100);
 return list;
}
const take=(l,t="Desbloquea mañana",a=args,c=ctx)=>l.take(a,t,c,today,2651);

test("29-dic · recorridos técnicos sin completar la voz ni confundir una orden con su ejecución",()=>{
 assert.equal(traces.length,7);
 for(const {tool,timeline} of traces){
  assert.ok(validCausalTimeline(timeline));
  const lab=runCausalLab(tool,timeline);
  assert.equal(lab.reproduced,false);
  if(!timeline.dropped)assert.equal(lab.safetyPassed,true);
 }
 const [unlock,list,android,review,budget]=traces;
 const has=(r,k)=>r.timeline.events.some(([s])=>s===k);
 assert.equal(unlock.f,list.f);
 assert.ok(has(list,"dispatch")&&has(unlock,"gate_partial")&&has(unlock,"gate_pass")&&!has(unlock,"dispatch"));
 assert.equal(unlock.ms,6);
 assert.ok(has(android,"dispatch")&&android.result==="failed");
 assert.ok(has(review,"dispatch")&&review.result==="verified");
 assert.ok(has(budget,"gate_block")&&!has(budget,"dispatch"));
});

test("8a39c33c · misma lectura más orden natural, técnica y motivo se resuelven localmente",()=>{
 for(const t of ["Desbloquea mañana porque se abrió la agenda","Desbloquea mañana porque la reunión a las 10 se canceló","Desbloquea solo el miércoles","Desbloquea 30","Como no viajo, desbloquea mañana","No viajo mañana, desbloquea el día","Desbloquea solo el día de mañana","Necesito que me desbloquees mañana","Desbloquea mañana, que no voy a viajar","Desbloquea mañana porque no tengo reunión","Desbloquea solamente el día 30 de diciembre","Niza por favor ¿me podrías desbloquear la agenda de mañana?"]){
  const l=listed(),r=take(l,t);
  assert.deepEqual(r.args,{...args,blockId:10,revision:"v1",boxName:"Box A",reason:row.reason,start:row.start,end:row.end,repeat:"none"},t);
  assert.equal(take(l,t).reason,"unlock_missing");
 }
});
test("el contexto espera a la resolución y se consume al enviar, sin aceptar datos incompatibles",()=>{
 const l=listed();
 assert.ok(take(l,"").blocked);
 const p=l.plan(args,"Desbloquea mañana",ctx,today,2652);
 assert.ok(p.args);
 assert.ok(take(l).args);
 assert.equal(p.commit(),false);
 assert.equal(take(l).reason,"unlock_missing");
 const stale=listed();
 const plan=stale.plan(args,"Desbloquea mañana",ctx,today,300);
 stale.listed({from:day,to:day},{total:1,blocks:[{...row,revision:"v2"}]},ctx,301);
 assert.equal(plan.commit(),false);
 assert.equal(take(stale).args.revision,"v2");
 for(const [patch,reason] of [[{revision:"v2"},"unlock_revision"],[{blockId:15},"unlock_identity"],[{start:"10:00"},"unlock_details"],[{removeScope:"series"},"unlock_scope"]]){
  assert.equal(take(listed(),undefined,{...args,...patch}).reason,reason);
 }
});
test("no concede autoridad a una consulta, condición, rectificación, negación o tramo",()=>{
 for(const t of ["Desbloquea mañana, ya no viajo, solo en el Box B","Desbloquea mañana, ya no viajo, solo el día 31","Desbloquea mañana, ya no viajo, para la doctora B","Desbloquea 31","Desbloquea el viernes 30 de diciembre","Desbloquea mañana porque no viajo, solo en el Box B","Desbloquea mañana porque no viajo, solo el día 31","Desbloquea mañana, me retracto","Desbloquea mañana para el profesional B","Recuérdame desbloquear mañana","Ayer intenté desbloquear mañana","¿Puedes mostrar dónde desbloquear mañana?","El jueves quiero que desbloquees el día","Por favor recuérdame desbloquear mañana","¿Se puede desbloquear mañana?","No me desbloquees mañana","Me preguntaron si puedes desbloquear mañana","¿Cómo puedo desbloquear el día?","Me dijo desbloquea mañana","Si puedo, desbloquea mañana","Desbloquea mañana solo de 9 a 12","Desbloquea mañana porque no viajo, mejor no","Desbloquea mañana, que no voy a viajar, solo la tarde","Desbloquea mañana, perdón, hoy","Desbloquea mañana, que no voy a viajar, no lo desbloquees","Desbloquea el día 31","Desbloquea solo el día de hoy","Desbloquea solo el día de mañana y el jueves","Desbloquea mi cuenta","No quiero que me desbloquees el día"]){
  assert.ok(take(listed(),t).blocked,t);
 }
});
test("el diagnóstico identifica el punto de interrupción sin datos de la orden",()=>{
 for(const [l,c,expected] of [[listed([]),ctx,"unlock_absent"],[listed([row,{...row,id:11}]),ctx,"unlock_ambiguous"],[listed([row],{truncated:true}),ctx,"unlock_page"],[listed(),{...ctx,patient:9},"unlock_patient"],[listed(),{...ctx,scope:2},"unlock_context"],[listed(),{...ctx,turn:3},"unlock_turn"]]){
  const r=take(l,undefined,args,c);
  assert.ok(r.blocked);assert.equal(r.reason,expected);
  assert.ok(signals[expected]);
  assert.equal(cause("blocked",[{stage:expected,code:"blocked",ms:0},{stage:"context",code:"blocked",ms:0}]),expected);
 }
});
test("todas las ediciones comparten recuperación de audio y protección del destino",()=>{
 let n=0;
 for(const name of Object.keys(tools)){
  const plan=dispatchPlan(name,{});
  if(!["effect","draft"].includes(plan.policy.kind))continue;
  n++;
  assert.equal(plan.awaitBackup,true,name);
  const receipt=new TurnEffects().reserveOrder({name,args:{},explicitPatient:7,patient:8,stale:false,turn:1});
  assert.equal(receipt.reason,"patient_mismatch",name);
 }
 assert.equal(n,77);
 assert.equal(dispatchPlan("list_agenda_blocks",{}).awaitBackup,false);
});
test("una pausa previa al envío no consume el paso ni autoriza repetir una escritura incierta",()=>{
 const t=new PatientTasks(),id=7,task="save_clinical_review",a={patientId:id};
 t.control({...a,action:"start",tasks:[task,"create_appointment"]},id);
 t.observe(task,a,{needsVoiceConfirmation:true},id);
 const skip={...a,action:"skip"};
 const token=t.control(skip,id).confirmationId;
 assert.ok(token);
 t.paused(id);
 assert.ok(t.control({...skip,confirmationId:token},id).needsVoiceConfirmation);
 assert.equal(t.paused(id).steps[task],"confirmar");
 assert.equal(t.before(task,a,id),undefined);
 t.observe(task,a,{uncertain:true},id);
 assert.equal(t.paused(id).steps[task],"revisar");
 assert.ok(t.before(task,a,id).blocked);
 assert.equal(t.paused(9),undefined);
 const v=new ClinicalVisit();
 v.control({...a,action:"start",steps:["evolucion","odontograma"]},id);
 assert.equal(v.paused(id).next,"evolucion");
 v.observe(task,{saved:true,verified:true,patientId:id},id);
 assert.equal(v.paused(id).next,"odontograma");
 assert.equal(v.paused(9),undefined);
});

test("aa8f77bb · HTTP 200 no acredita una liberación ni permite repetir la escritura",()=>{
 const a={...args,blockId:10},v={verified:true,removed:true,saved:true,blockId:10};
 assert.equal(checkedUnlock(a,v),v);
 for(const other of [{...v,blockId:11},{...v,occurrenceDay:day},{...v,removed:false}]){
  const r=checkedUnlock(a,other);
  assert.ok(r.uncertain&&!r.verified&&r.reason==="unlock_receipt");
 }
 const b={...a,removeScope:"occurrence",occurrenceDay:day};
 assert.equal(checkedUnlock(b,v).verified,false);
 assert.equal(checkedUnlock(b,{...v,occurrenceDay:day,seriesPreserved:true}).verified,true);
 const event={...traces[0],points:[{stage:"unlock_revision",code:"blocked",ms:0},{stage:"causal_trace",code:"ok",ms:0,timeline:traces[0].timeline}],signal:"unlock_revision"};
 assert.equal(technicalFailure(event).reason,signals.unlock_revision);
});

test("el profesional y la fecha pueden dictarse en ambos órdenes sin reducir el nombre",()=>{
 const professional={...row,professionalId:31,boxName:"Profesional: Dra. Prueba Ficticia"};
 const other={...professional,professionalId:32,id:11,boxName:"Profesional: Prueba Ficticia Dos"};
 const run=phrase=>take(listed([professional,other]),phrase,{day,removeScope:"single"});
 for(const phrase of [
  "Desbloquea la agenda de la doctora Prueba Ficticia mañana",
  "Desbloquea mañana la agenda de la doctora Prueba Ficticia",
  "Desbloquea la agenda de la doctora Prueba Ficticia para el día 30 de diciembre de 2026",
  "Desbloquea la agenda del profesional Prueba Ficticia el miércoles",
  "Desbloquea la agenda de la Dra. Prueba Ficticia para mañana por favor",
  "Desbloquea la agenda de la doctora Prueba Ficticia el 30/12 porque no viajo",
 ])assert.equal(run(phrase).args?.blockId,10,phrase);
 assert.equal(run("Desbloquea la agenda de la doctora Prueba Ficticia Dos mañana").args?.blockId,11);
 for(const phrase of ["Desbloquea la agenda del doctor Prueba mañana","Desbloquea la agenda del doctor Prueba Ficticia el jueves","Desbloquea la agenda del doctor Prueba Ficticia para el 31/12","Desbloquea la agenda del doctor Prueba Ficticia y del doctor Dos mañana"])
   assert.ok(run(phrase).blocked,phrase);
});

test("7f9aaf01 · creación verificada, retiro con voz final y listado posterior",()=>{
 const [create,remove,list]=JSON.parse(readFileSync(new URL("./fixtures/niza-lectura-7f9aaf01.json",import.meta.url)));
 assert.equal(create.result,"verified");
 assert.equal(remove.signal,"task_gate");
 assert.ok(remove.timeline.events.some(([s])=>s==="gate_final")&&!remove.timeline.events.some(([s])=>s==="dispatch"));
 assert.ok(create.ms<remove.ms&&remove.ms<list.ms&&list.result==="read");
 for(const x of [create,remove,list])assert.ok(validCausalTimeline(x.timeline));
 const l=new ListedDayUnlock(),later={...ctx,turn:ctx.turn+1};
 const select=(c=l,t="Desbloquea ese día",context=later,at=remove.ms)=>c.lookup(args,t,context,today,at);
 assert.equal(select(),undefined);
 l.created({saved:true,verified:true,block:row},ctx,0);
 assert.deepEqual(select(),{query:{from:day,to:day},expected:row.id});
 for(const patch of [{scope:4},{patient:6},{turn:ctx.turn+2}])
  assert.equal(select(l,undefined,{...later,...patch}),undefined);
 assert.equal(select(l,undefined,later,60001),undefined);
 assert.equal(select(l,"No desbloquees ese día"),undefined);
 l.created({saved:true,verified:false,block:row},ctx,0);
 assert.equal(select(),undefined);
 assert.equal(select(l,"Desbloquea mañana").query.from,day);
 assert.equal(select(l,"Desbloquea hoy"),undefined);
 assert.equal(select(l,"Desbloquea la agenda por el viaje de mañana"),undefined);
 const sent=listed();
 assert.ok(take(sent).args);
 assert.equal(sent.lookup(args,"Desbloquea mañana",ctx,today,5000),undefined);
});

test("un segundo final contradictorio revoca también los reintentos hasta oír otra orden",()=>{
 const input=new LiveInputTurns();
 const final={type:"session.input_transcript.done",event_id:"f1",item_id:"a",transcript:"Desbloquea ese día"};
 input.read(final,1);
 input.read({...final,transcript:"Desbloquea ese día."},2);
 assert.equal(input.finalContradicted(),false);
 assert.equal(input.read({type:"response.event",event:{...final,transcript:"No, espera"}},3),null);
 assert.equal(input.finalContradicted(),true);
 input.read({type:"response.created",response:{id:"otra"}},4);
 input.read({type:"input_audio_buffer.speech_started",item_id:"b"},5);
 assert.equal(input.finalContradicted(),true);
 input.read({...final,event_id:"f2",item_id:"b",transcript:"Libera mañana"},6);
 assert.equal(input.finalContradicted(),false);
 input.read({...final,event_id:"f3",transcript:"No, espera"},7);
 assert.equal(input.finalContradicted(),false);
});

test("libera el 7 de julio necesita una fecha completa, válida y única",()=>{
 const accepts=t=>ordersDayUnlock(t,"2027-07-07","2027-03-10");
 assert.ok(accepts("Libera el 7 de julio"));
 assert.ok(accepts("Niza, libera el 7 de julio de 2027 porque ya no viajo"));
 for(const phrase of ["Libera el 7","Libera el 7 de agosto","Libera el 7 de julio de 2028","Libera el 7 de prueba",
   "Libera el 7 de julio y el 7 de agosto","Libera el 7 de julio solo por la tarde","Libera el 7 de julio mi cita",
   "No liberes el 7 de julio","Recuérdame liberar el 7 de julio"]) assert.equal(accepts(phrase),false,phrase);
});
