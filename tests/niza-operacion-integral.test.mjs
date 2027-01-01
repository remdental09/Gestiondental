import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineSwitch} from '../lib/niza-engines.ts';
import {LiveResumeJournal} from '../lib/live-resume-journal.ts';
import {clinicCapabilities,clinicOperationsTool} from '../lib/live-clinic-operations.ts';
import {parseLiveNavigation} from '../lib/live-navigation.ts';
import {apiDenied,navAllowed,tabAllowed} from '../lib/role-policy.ts';
import {canUseLiveSharedWrite} from '../lib/live-shared-role.ts';
import {periodontalReceipt} from '../lib/niza-periodontal-receipt.ts';
import {runRecordManagement} from '../lib/live-record-management.ts';
import {summarizePerio} from '../app/clinical-data.ts';

const map=clinicCapabilities();
for(const role of ['titular','admin','dentista','recepcion','asistente']){
 test('Accesos y rutas de '+role,()=>{
  const professional=['titular','admin','dentista'].includes(role);
  for(const path of ['/api/live/action','/api/live/session','/api/niza/chat'])
   assert.equal(!apiDenied(role,'POST',path),professional);
  assert.equal(canUseLiveSharedWrite(role,'save_periodontal_exam'),professional);
  for(const {screen,tools} of map.sections){
   assert.ok(tools.length);
   if(navAllowed(role,screen))assert.equal(parseLiveNavigation('open_section',{section:screen}).section,screen);
  }
  for(const {screen,tools} of map.patientTabs){
   assert.ok(tools.length);
   if(tabAllowed(role,screen))assert.equal(parseLiveNavigation('open_patient_record',{patientId:7,tab:screen}).tab,screen);
  }
 });
}
test('Catálogo completo de operaciones y distinción de presupuesto en ficha',()=>{
 const ops=new Set([...map.sections,...map.patientTabs].flatMap(x=>x.operations||[]));
 for(const op of clinicOperationsTool.parameters.properties.operation.enum)assert.ok(ops.has(op),op);
 assert.equal(clinicCapabilities('Ficha: presupuestos').screen,'presupuestos');
 assert.equal(clinicCapabilities('Presupuestos').screen,'Presupuestos');
});
test('Live ignora acuse tardío, recupera catálogo incompleto y rechaza función ausente',async()=>{
 const events=[], tools=[{name:'get_dental_chart'},{name:'save_budget_draft'}];
 const sw=new EngineSwitch(e=>{events.push(e);return true},tools,200);
 const pending=sw.ensure('get_dental_chart');
 const ack=(i,tools)=>sw.handle({type:'session.updated',client_event_id:events[i].event_id,session:{delegation:{responses:{tools}}}});
 ack(0,[]);await Promise.resolve();
 assert.equal(events.length,2);
 ack(0,tools);assert.equal(sw.engine,'directo');
 ack(1,tools);assert.equal(await pending,undefined);assert.equal(sw.engine,'todos');
 assert.equal((await sw.ensure('inexistente')).reason,'unregistered');
});
test('sin acuse, el primer intento no escribe; si GPT-Live vuelve a llamar la función, la llamada prueba la carga',async()=>{
 const events=[],sw=new EngineSwitch(e=>{events.push(e);return true},[{name:'save_budget_draft'}],10);
 assert.equal((await sw.ensure('save_budget_draft')).reason,'engine_unavailable');
 const sent=events.length;
 assert.equal(await sw.ensure('save_budget_draft'),undefined);
 assert.equal(events.length,sent,'no vuelve a esperar otra carga');
 assert.equal(sw.engine,'desconocido');
 // Redirigida por la app: no es una llamada de GPT-Live a esa función. Pide la carga y acepta el acuse.
 const retry=sw.ensure('save_budget_draft','manage_clinic_operations');
 sw.handle({type:'session.updated',client_event_id:events.at(-1).event_id});
 assert.equal(await retry,undefined);assert.equal(sw.engine,'presupuestos');
 // Un rechazo tardío, ya agotada la espera, también la mantiene bloqueada.
 const lateEvents=[],late=new EngineSwitch(e=>{lateEvents.push(e);return true},[{name:'save_budget_draft'}],10);
 await late.ensure('save_budget_draft');
 late.handle({type:'error',error:{client_event_id:lateEvents.at(-1).event_id}});
 assert.equal((await late.ensure('save_budget_draft')).reason,'engine_unavailable');
 // Un rechazo explícito sí mantiene bloqueada la escritura, también en el segundo intento.
 const refused=new EngineSwitch(e=>{queueMicrotask(()=>refused.handle({type:'error',error:{client_event_id:e.event_id}}));return true},[{name:'save_budget_draft'}],10);
 for(let i=0;i<2;i++)assert.equal((await refused.ensure('save_budget_draft')).reason,'engine_unavailable');
});
test('No hereda autorizaciones ni mezcla fichas al reanudar',()=>{
 const j=new LiveResumeJournal();
 j.started('a','save_budget_draft',{patientId:1,confirmationId:'no-reutilizar'});
 assert.match(j.instruction(),/SIN RECIBO/);assert.doesNotMatch(j.instruction(),/no-reutilizar/);
 j.bindPatient(2);j.finished('a','{"saved":true}');assert.equal(j.instruction(),'');
});
test('El recibo periodontal exige ficha, fecha, ID y relectura',()=>{
 const r={patient:{id:1},verified:true,saved:true,examId:7,recordedAt:new Date().toISOString()};
 assert.equal(periodontalReceipt(200,r,1,true).verified,true);
 for(const patch of [{patient:{id:2}},{examId:undefined},{recordedAt:'?'},{verified:false},{error:'fallo'}])
  assert.equal(periodontalReceipt(200,{...r,...patch},1,true).verified,false);
 assert.equal(periodontalReceipt(200,r,1,false).refresh,false);
 assert.equal(periodontalReceipt(403,null,1,true).saved,false);
 assert.equal(summarizePerio({teeth:{36:{mobility:'I'}}}).measured,0);
});
test('Desde Inicio, cambiar clínica invalida la confirmación sin escribir',async()=>{
 const args={patientId:1,examId:5,toothFDI:36,operation:'update',reading:{mobility:'II'}};
 let writes=0;
 const deps={conversation:{},current:()=>true,home:{name:'Prueba',scope:'A'},request:async(_,init)=>{
  if(init.method==='POST')writes++;
  return Response.json({patients:[{id:1}],periodontalExams:{1:[{id:5,teeth:{36:{mobility:'I'}}}]}});
 }};
 const ask=await runRecordManagement('manage_periodontal_reading',args,deps);
 assert.ok(ask.confirmationId);
 deps.home.scope='B';
 const changed=await runRecordManagement('manage_periodontal_reading',{...args,confirmationId:ask.confirmationId},deps);
 assert.equal(changed.ok,false);assert.equal(writes,0);
});
