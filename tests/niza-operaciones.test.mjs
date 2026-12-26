import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineSwitch} from '../lib/niza-engines.ts';
import {LiveResumeJournal} from '../lib/live-resume-journal.ts';
import {LiveOrchestrator,operationPhase} from '../lib/live-orchestrator.ts';
import {budgetTooth,budgetPesos,editVoiceBudget} from '../lib/live-budget.ts';
import {explicitMobileDisplay} from '../lib/live-show-phrase.ts';
import {isBudgetDisplayRequest} from '../lib/niza-budget-presentation.ts';
import {routeLiveContext} from '../lib/live-context-route.ts';

test('una consulta no pide abrir la ficha ni otra vista',async()=>{
 for(const t of ['Muéstrame','Quiero ver la ficha','Enséñame el documento','Llévame a esa sección','Baja hasta pagos','Vuelve al formulario anterior'])assert.ok(explicitMobileDisplay(t),t);
 for(const t of ['Enséñame el documento','Muéstrame la ficha','Prepara el presupuesto sin abrirlo','Cuando te diga muéstrame','Hay que ver el presupuesto'])assert.equal(isBudgetDisplayRequest(t,true),false,t);
 for(const t of ['Muéstrame','Quiero ver el resultado','Abre el presupuesto'])assert.ok(isBudgetDisplayRequest(t,true),t);
 // Equivalencia operativa: una preparación que solo existe en la ficha la abre como soporte, aunque no se pidiera verla.
 let view={section:'Agenda'};
 const bridge={active:()=>true,blocked:()=>false,screen:()=>view,allowPresentation:false,wait:async()=>{},
  navigate:t=>{view={section:'Ficha clínica',patientId:t.patientId};return {shown:true,message:''}}};
 assert.equal(await routeLiveContext('structure_clinical_evolution',{patientId:1,fullName:'Ana',transcript:'x'},bridge),null);
 assert.deepEqual(view,{section:'Ficha clínica',patientId:1});
 // Sin inhibiciones (20-dic-2026): una escritura confirmada o con otra ficha abierta abre la ficha pedida, como haría una persona.
 view={section:'Inicio'};
 assert.equal(await routeLiveContext('manage_implant_record',{patientId:1,confirmationId:'c'},bridge),null);
 assert.deepEqual(view,{section:'Ficha clínica',patientId:1});
 view={section:'Ficha clínica',patientId:2};
 assert.equal(await routeLiveContext('manage_implant_record',{patientId:1},bridge),null);
 assert.deepEqual(view,{section:'Ficha clínica',patientId:1});
 // Lo escrito sin guardar en otro formulario se conserva, y la identidad sigue siendo obligatoria.
 view={section:'Inicio'};
 assert.match(await routeLiveContext('manage_implant_record',{patientId:1},{...bridge,blocked:()=>true,navigate:()=>assert.fail()}),/Conservé el formulario/);
 assert.match(await routeLiveContext('manage_implant_record',{},{...bridge,navigate:()=>assert.fail()}),/identifica una sola ficha/);
});
test('pieza y precio literales respetan la preferencia sin inventar equivalencias',()=>{
 assert.equal(budgetTooth('12','chile'),24);
 assert.equal(budgetTooth('12','fdi'),12);
 assert.equal(budgetTooth('1.2','chile'),12);
 assert.equal(budgetTooth('Chile 12','fdi'),24);
 assert.equal(budgetTooth('12'),null);
 assert.equal(budgetPesos('250 mil pesos'),250000);
 assert.equal(budgetPesos('$300.000'),300000);
 for(const value of ['250 o 300 mil','1.5','250.000 mil'])assert.equal(budgetPesos(value),null);
 assert.equal(editVoiceBudget('Plan',[],{operation:'add',row:{label:'Corona',toothInput:'12',teeth:[12]}},undefined,'chile').ok,false);
});
test('el motor espera el acuse correcto, cambia de área y distingue falta de registro', async()=>{
 const sent=[];
 const engines=new EngineSwitch(e=>{sent.push(e);return true},['get_evolution','edit_budget_draft'].map(name=>({name})),500);
 for(const [tool,home] of [['get_evolution','clinico'],['edit_budget_draft','presupuestos']]){
  const pending=engines.ensure(tool);
  engines.handle({type:'session.updated',client_event_id:'anterior'});
  assert.notEqual(engines.engine,home);
  engines.handle({type:'session.updated',client_event_id:sent.at(-1).event_id});
  assert.equal(await pending,undefined);
  assert.equal(engines.engine,home);
 }
 assert.equal((await engines.ensure('ausente')).reason,'unregistered');
 assert.deepEqual(engines.describe(['get_evolution','edit_budget_draft','ausente']).map(t=>[t.registered,t.loaded]),[[true,false],[true,true],[false,false]]);
});
test('recuperación del catálogo completo y fallo de transporte',async()=>{
 let attempts=0;
 const engine=new EngineSwitch(e=>{if(++attempts===1)return false;queueMicrotask(()=>engine.handle({type:'session.updated',client_event_id:e.event_id}));return true},[{name:'get_evolution'}]);
 await engine.ensure('get_evolution');assert.equal(engine.engine,'todos');
 const offline=new EngineSwitch(()=>false,[{name:'get_evolution'}]);
 assert.equal((await offline.ensure('get_evolution')).reason,'engine_unavailable');
});
test('una interrupción no reejecuta escrituras y se conserva el folio sin credenciales',async()=>{
 const journal=new LiveResumeJournal();
 journal.started('id','send_budget_email',{budgetId:19,confirmationId:'secreto'});
 assert.match(journal.instruction(),/SIN RECIBO/);
 journal.finished('id',JSON.stringify({sent:true,budgetId:19,confirmationId:'secreto'}));
 assert.match(journal.instruction(),/19/);assert.doesNotMatch(journal.instruction(),/secreto/);
 journal.started('next','get_budget_draft',{patientId:1});journal.started('other','get_budget_draft',{patientId:2});
 assert.doesNotMatch(journal.instruction(),/send_budget_email/);
 const q=new LiveOrchestrator(),epoch=q.beginSession();
 const stale=q.enqueue(epoch,()=>true,async()=>assert.fail());q.endSession();await stale;
 assert.equal(operationPhase({sent:true}),'reported_success');
 assert.equal(operationPhase({sent:false,uncertain:true}),'unknown');
 assert.equal(operationPhase({sent:false,prepared:true}),'proposal');
});

test('anamnesis distingue permiso, respuesta incompleta y cambio de ficha en espera',async()=>{
 const {runNizaFileTool}=await import('../lib/niza-file-tools.ts');
 let active=true;
 const read=request=>runNizaFileTool('read_patient_anamnesis',{patientId:1},{file:null,conversation:{},approved:false,current:()=>active,request});
 assert.match((await read(async()=>Response.json({},{status:403}))).message,/rol/);
 assert.equal((await read(async()=>Response.json({}))).ok,false);
 const pending=read(async()=>{await new Promise(resolve=>setTimeout(resolve,10));return Response.json({anamnesis:{}})});
 active=false;
 const result=await pending;
 assert.equal(result.ok,false);assert.equal('anamnesis' in result,false);
});
