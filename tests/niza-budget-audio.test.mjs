import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptsBudgetClip,heardPriceQuestion,priceQuestion} from '../lib/niza-budget-audio.ts';
import {runBudgetSave,takeBudgetPriceConfirmation,isExactPendingPriceConfirmation} from '../lib/niza-budget-save.ts';
import {askVoiceConfirmation,takeVoiceConfirmation} from '../lib/live-voice-confirm.ts';

test('sólo una pregunta completa y una orden inequívoca',()=>{
 assert.ok(heardPriceQuestion(priceQuestion));
 assert.ok(!heardPriceQuestion(priceQuestion.slice(0,-1)));
 assert.ok(!heardPriceQuestion('¿Desea guardar?'));
 for(const s of ['Sí, guárdalo.','Sí, guarda','Guárdalo'])assert.ok(acceptsBudgetClip(s));
 for(const s of ['','Sí','Sí, guarda No, no guardes.','Sí, guárdalo y no, no guardes.','No, no guardes','¿Guárdalo?','Guárdalo para otro paciente','No guardes. Sí, guárdalo.'])assert.ok(!acceptsBudgetClip(s));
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
