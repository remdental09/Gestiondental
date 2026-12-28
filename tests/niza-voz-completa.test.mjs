import test from 'node:test';
import assert from 'node:assert/strict';
import {voiceQuestion as check,routeDoubt,unconfirmedRetry} from '../lib/niza-voice-completeness.ts';
const budget=(treatment,text,previous=[])=>check('make_budget',{items:[{treatment}]},text,previous,true);
test('un número aislado no elige una pieza',()=>{
 for(const phrase of ['La trece','la 13','La tres.']) assert.equal(check('open_patient_record',{tooth:'13'},phrase,[],true).executed,false);
 assert.equal(check('open_patient_record',{tooth:'13'},'abre la pieza 13',[],true),undefined);
 assert.equal(check('mark_teeth',{},'Pieza 3, resina oclusal',[],true),undefined);
});
test('el implante aislado no reemplaza una corona',()=>{
 assert.ok(budget('implante','Implante'));
 assert.ok(budget('implante','Una corona sobre implante'));
 assert.ok(budget('implante','Sigue con la pieza 19',['Implante']));
 assert.equal(budget('implante','Añade un implante en la pieza 19'),undefined);
 assert.ok(budget('corona sobre implante','Corona sobre implante CAD CAM'));
 const corona={items:[{treatment:'corona sobre implante',where:'13'}]};
 assert.ok(check('make_budget',corona,'Corona sobre implante',['Pieza 13 obturación cervical'],true));
 assert.equal(check('make_budget',corona,'Corona sobre implante',['Pieza 13'],true),undefined);
 assert.equal(check('make_budget',corona,'En la pieza 13 corona sobre implante',[],true),undefined);
});
test('espera el final del dictado y respeta el tipo documental',()=>{
 const evolution=(phrase,ready)=>check('structure_clinical_evolution',{},phrase,[],ready);
 assert.ok(evolution('Se atendió durante la mañana',false));
 assert.ok(evolution('Redacta este certificado',true));
 assert.equal(evolution('Prepara la evolución',true),undefined);
 assert.equal(check('structure_document_dictation',{kind:'certificado'},'Este certificado',[],true),undefined);
});
test('una vía dudosa no implica saludo ni autorización',()=>{
 assert.ok(routeDoubt('Hola.','Un comprimido'));
 assert.ok(routeDoubt('Oral','¿Cuál es la vía?'));
 assert.ok(!routeDoubt('Hola','Buenos días'));
 assert.ok(!routeDoubt('Hola, abre la agenda','Una cápsula'));
});
test('superficies no se heredan al cambiar de prestación',()=>{
 assert.ok(budget('composite cervical de dos caras','En la 21 composite cervical',['Dos caras']));
 assert.equal(budget('composite cervical','En la 21 composite cervical'),undefined);
 assert.equal(budget('composite cervical de dos caras','Cervical de dos caras'),undefined);
 assert.equal(budget('obturación de dos caras','En la 10 también'),undefined);
});
test('no atribuir llamadas inexistentes ni confundir una denegación',()=>{
 for(const phrase of ['Lo intento nuevamente','Reintento prepararlo','Hago una última comprobación','Intento desplazarla otra vez']){
  assert.ok(unconfirmedRetry(phrase,[]));
  assert.ok(!unconfirmedRetry(phrase,['scroll_screen','structure_clinical_evolution']));
 }
 assert.ok(!unconfirmedRetry('Reintento prepararlo. No se pudo preparar',[]));
 assert.ok(unconfirmedRetry('Preparo la evolución',['consult_speakdent_manual']));
 assert.ok(unconfirmedRetry('Reviso la agenda',['find_patient']));
 assert.ok(!unconfirmedRetry('Reviso la agenda',['list_agenda']));
});
test('filas editadas, rectificaciones y varias piezas',()=>{
 const edit=(label,text)=>check('edit_budget_draft',{operation:'update',row:{label,toothInput:'21'}},text,[],true);
 assert.ok(edit('implante','Implante'));
 assert.ok(edit('composite cervical dos caras','Pieza once dos caras y pieza veintiuno composite cervical'));
 assert.ok(check('structure_clinical_evolution',{},'Prepara la evolución, perdón, mejor el certificado',[],true));
 assert.equal(check('structure_clinical_evolution',{},'Certificado, perdón, mejor la evolución',[],true),undefined);
 assert.ok(edit('composite cervical dos caras','Misma paciente, pieza 21 composite cervical'));
 assert.ok(edit('composite cervical dos caras','Pieza 11 dos caras y pieza 21 composite cervical'));
 assert.ok(check('open_patient_record',{tooth:'13'},'la',[],true));
 assert.ok(check('structure_clinical_evolution',{},'No hagas evolución, redacta un certificado',[],true));
 assert.equal(edit('composite cervical','En la 21 composite cervical'),undefined);
});
import {applyOneStep} from '../lib/budget-one-step.ts';
test('una corona precisada conserva la original hasta aclarar, las otras piezas avanzan',()=>{
 const ctx={tariffs:[],numbering:'chile'};
 const first=applyOneStep([],[{treatment:'corona sobre implante CAD/CAM',where:'pieza diecinueve'}],ctx);
 const result=applyOneStep(first.items,['doce','catorce','diecinueve'].map(n=>({treatment:'corona unitaria implanto soportada de zirconio CAD/CAM',where:'pieza '+n,price:'según arancel'})),ctx);
 assert.equal(result.added,2);
 assert.equal(result.items.length,3);
 assert.deepEqual(result.items[0],first.items[0]);
 assert.equal(result.problems.length,1);
 assert.match(result.problems[0].reason,/editar la existente/);
 const partial=applyOneStep(first.items,[{treatment:'corona provisoria',where:'pieza diecinueve'}],ctx);
 assert.equal(partial.added,1);
});
test('variantes de corona, caras en palabras y herramientas de otro tipo',()=>{
 const ctx={tariffs:[],numbering:'chile'};
 for(const [a,b] of [
  ['corona sobre implante','corona sobre implante CAD CAM'],
  ['corona sobre implante CAD/CAM','corona de zirconio sobre implante CAD CAM'],
  ['corona unitaria implanto soportada de zirconio CAD/CAM','corona sobre implante']
 ]){
  const result=applyOneStep([],[a,b].map(treatment=>({treatment,where:'pieza diecinueve'})),ctx);
  assert.equal(result.items.length,1);
  assert.equal(result.problems.length,1);
  assert.ok(applyOneStep(result.items,[{index:0,price:'según arancel'}],ctx).problems.length);
 }
 assert.ok(check('make_budget',{items:[{treatment:'composite cervical dos caras',where:'pieza veintiuno'}]},'pieza once dos caras y pieza veintiuno composite cervical',[],true));
 assert.ok(unconfirmedRetry('Preparo la evolución',['structure_document_dictation']));
});