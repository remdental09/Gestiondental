import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyWrite} from '../lib/live-write-verify.ts';
import {withVoiceDialogs,takeLateVoiceDialogs} from '../lib/live-voice-confirm.ts';

const args={patientId:7,day:'2027-01-04',time:'10:00',minutes:30};
const row={...args,appointmentId:5};
function verify(change={},read=async()=>({appointments:[row]}),move=false){
 const appointment={...args,id:5,patient_id:7,...change};
 return verifyWrite(move?'move_app_appointment':'create_appointment',move?row:args,
 JSON.stringify({[move?'changed':'created']:true,appointment}),read).then(JSON.parse);
}
for(const move of [false,true]){
 test((move?'mover':'crear')+' compara la orden, el resultado y la relectura',async()=>{
  assert.equal((await verify({},undefined,move)).verified,true);
  for(const change of [{patient_id:9},{minutes:60},{time:'11:00'},{day:'2027-01-05'}]){
   const r=await verify(change,async()=>({appointments:[{...row,...change,patientId:change.patient_id??7}]}),move);
   assert.equal(r.verificationFailed,true);
  }
  assert.equal((await verify({},async()=>({appointments:[{...row,patientId:8}]}),move)).verified,false);
 });
}
test('recuperar una lectura sin repetir la escritura',async()=>{
 let calls=0;
 const r=await verify({},async name=>{assert.equal(name,'list_app_appointments');if(++calls===1)throw Error();return {appointments:[row]}});
 assert.equal(calls,2);assert.equal(r.verified,true);
 assert.equal((await verify({},async()=>null)).verificationUnavailable,true);
});
test('una aprobación no acepta otra pregunta ni una pregunta tardía',async()=>{
 globalThis.window={confirm:()=>true,alert:()=>{},prompt:()=>null};
 try{
  await withVoiceDialogs(true,async()=>{window.alert('Aviso');assert.equal(window.confirm('Primera'),true);assert.equal(window.confirm('Segunda'),false);});
  await withVoiceDialogs(true,async()=>{});
  assert.equal(window.confirm('Tardía'),false);
  assert.equal(takeLateVoiceDialogs()[0].answered,false);
 }finally{delete globalThis.window;}
});
test('preparar correo no abre el PDF y el abono solo reintenta lectura',()=>{
 const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
 // Solo la vista previa abre el PDF; preparar o enviar el correo nunca pasa por ella.
 assert.match(panel,/else if\(item.name==="preview_budget_pdf"\)\{\s*const previewWords=utteranceRef.current;\s*const previewCurrent=\(\)=>[^;]+;\s*const opened=await budgetActionRef.current\?\.\("preview_budget_pdf",args,undefined,false,undefined,previewCurrent\)/);
 assert.match(panel,/result=await offerBudgetEmail\(patientId,budgetId\)/);
 assert.match(panel,/previous.evolution.id !== evolutionId/);
 assert.match(panel,/screenRef.current\?\.patientId === registered.patientId/);
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(page,/await freshBudget\(args.budgetId,queryPatient.id\);[^{}]*if\(!budget\)return [^;]+;\s*if\(name==="preview_budget_pdf"\)\{\s*if\(scope!==budgetScopeRef.current\|\|previewCurrent&&!previewCurrent\(\)\)\s*return \{ok:false,opened:false/);
 assert.match(page,/const after=await readFresh\(\).catch[\s\S]{0,160}return readFresh\(\)/);
});

test('dos acciones solapadas no heredan aprobaciones al terminar fuera de orden',async()=>{
 const {withVoiceDialogs}=await import('../lib/live-voice-confirm.ts?overlap');
 globalThis.window={confirm:()=>true,alert:()=>{},prompt:()=>null};
 try{
  let finishFirst,finishSecond;
  const first=withVoiceDialogs(true,()=>new Promise(r=>{finishFirst=r}));
  const second=withVoiceDialogs(true,()=>new Promise(r=>{finishSecond=r}));
  assert.equal(window.confirm('Cruce'),false);
  finishFirst();await first;
  assert.equal(window.confirm('Segunda'),false);
  finishSecond();await second;
  assert.equal(window.confirm('Tardía'),false);
 }finally{delete globalThis.window;}
});
