import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetClipFailure,acceptsBudgetClip,heardPriceQuestion,priceQuestion} from '../lib/niza-budget-audio.ts';
import {redirectPendingPrice,runBudgetSave,takeBudgetPriceConfirmation,isExactPendingPriceConfirmation} from '../lib/niza-budget-save.ts';
import {askVoiceConfirmation,takeVoiceConfirmation} from '../lib/live-voice-confirm.ts';

test('sólo una pregunta completa y una orden inequívoca',()=>{
 assert.ok(heardPriceQuestion(priceQuestion));
 assert.ok(!heardPriceQuestion(priceQuestion.slice(0,-1)));
 assert.ok(!heardPriceQuestion('¿Desea guardar?'));
 for(const s of ['Sí','Sí.','Sí, guárdalo.','Sí, guarda','Guárdalo'])assert.ok(acceptsBudgetClip(s));
 for(const s of ['','¿Sí?','Sí, pero espera','Sí, guarda No, no guardes.','Sí, guárdalo y no, no guardes.','No, no guardes','¿Guárdalo?','Guárdalo para otro paciente','No guardes. Sí, guárdalo.'])assert.ok(!acceptsBudgetClip(s));
});
test('ticket de un solo uso y relectura antes de escribir',async()=>{
 for(const change of [{patientId:2},{revision:'b'},{draftId:'otro'},{}]){
 const args={patientId:1,draftId:'uno',revision:'a',allowUndefinedValues:true};
 const pending={...args,turn:1};
 const {confirmationId}=askVoiceConfirmation('save_budget_draft',args,priceQuestion);
 const call={...args,confirmationId};
 const text='Sí, guárdalo.';
 let writes=0;
 const attempt=async()=>{
 const confirmed=takeBudgetPriceConfirmation(text,acceptsBudgetClip(text),pending,args,2,isExactPendingPriceConfirmation(call,{id:confirmationId},pending),()=>takeVoiceConfirmation('save_budget_draft',call));
 if(!confirmed)return;
 await runBudgetSave({supplied:args,activePatient:1,current:()=>true,text:()=>text,confirmed,handler:async(name,input)=>{
 if(name==='get_budget_draft')return {ok:true,...args,...change};
 assert.deepEqual(input,args);writes++;return {ok:true,saved:true,verified:true};
 }});
 };
 await Promise.all([attempt(),attempt()]);
 assert.equal(writes,Object.keys(change).length?0:1);
 }
});

test('una captura fallida se cierra sin reintento y una negativa veta aun con audio afirmativo',()=>{
 for(const clip of ['',undefined])assert.equal(budgetClipFailure(clip,false).reason,'price_audio_unavailable');
 assert.equal(budgetClipFailure(null,false).reason,'price_not_authorized');
 assert.equal(budgetClipFailure('Sí.',true).reason,'price_not_authorized');
 assert.equal(budgetClipFailure('Sí.',false),null);
});

test('sin final no se puede recomponer ni guardar para otro paciente, borrador o revisión',()=>{
 const pending={patientId:1,draftId:'A',revision:'3'},ticket={id:'token'};
 const args={...pending,confirmationId:ticket.id,allowUndefinedValues:true};
 for(const change of [{patientId:2},{draftId:'B'},{revision:'4'},{confirmationId:'otro'},{allowUndefinedValues:false},{}]){
  for(const name of ['make_budget','save_budget_draft']){
   const redirect=redirectPendingPrice(name,{...args,...change},ticket,pending,false);
   if(name==='save_budget_draft'&&!Object.keys(change).length){assert.equal(redirect,null);continue;}
   assert.equal(redirect.executed,false);
   assert.deepEqual(redirect.arguments,{...pending,allowUndefinedValues:true});
   assert.equal(redirect.confirmationId,ticket.id);
  }
 }
});
