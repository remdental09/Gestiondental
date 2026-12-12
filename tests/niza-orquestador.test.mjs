import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LiveOrchestrator, operationPhase } from '../lib/live-orchestrator.ts';
import { liveFailureMessage } from '../lib/live-failures.ts';
import { prepareLivePatientIntake } from '../lib/live-patient-intake.ts';
test('serializa operaciones de voz aun si el primer motor espera', async () => {
  const q=new LiveOrchestrator(), epoch=q.beginSession(), seen=[];
  let release;const wait=new Promise(resolve=>release=resolve);
  const a=q.enqueue(epoch,()=>true,async()=>{seen.push('start1');await wait;seen.push('end1')});
  const b=q.enqueue(epoch,()=>true,async()=>{seen.push('start2')});
  await Promise.resolve();assert.deepEqual(seen,['start1']);release();await Promise.all([a,b]);
  assert.deepEqual(seen,['start1','end1','start2']);
});
test('no ejecuta operaciones en cola de sesión cerrada y no bloquea la nueva sesión tras error',async()=>{
  const q=new LiveOrchestrator(), epoch=q.beginSession(), seen=[];
  let release;const wait=new Promise(resolve=>release=resolve);
  const a=q.enqueue(epoch,()=>true,async()=>{await wait;throw new Error('simulado')});
  const b=q.enqueue(epoch,()=>true,async()=>{seen.push('obsoleta')});
  await Promise.resolve();q.endSession();const next=q.beginSession();
  const c=q.enqueue(next,()=>true,async()=>{seen.push('nueva')});
  release();await Promise.allSettled([a,b,c]);assert.deepEqual(seen,['nueva']);
});
test('distingue pasos pendientes de resultado final, y falla parcial de éxito',()=>{
  assert.equal(operationPhase({created:true,saved:true,inProgress:true,nextQuestion:'¿Género?'}),'awaiting_input');
  assert.equal(operationPhase({done:false,needsVoiceConfirmation:true}),'awaiting_confirmation');
  assert.equal(operationPhase({prepared:true,saved:false}),'proposal');
  assert.equal(operationPhase({saved:false,applied:2}),'partial');
  assert.equal(operationPhase({saved:false,inProgress:true,error:'red'}),'failed');
  assert.equal(operationPhase({saved:true}),'reported_success');
  assert.equal(operationPhase({pressed:true}),'observed');
  assert.equal(liveFailureMessage(JSON.stringify({prepared:true,saved:false})),null);
  assert.equal(liveFailureMessage(JSON.stringify({needsVoiceConfirmation:true,done:false})),null);
  assert.ok(liveFailureMessage(JSON.stringify({prepared:false,message:'motor no disponible'})));
  assert.ok(liveFailureMessage(JSON.stringify({saved:false,inProgress:true,error:'red'})));
});
test('retomar ingreso no equivale a crear otro; panel usa cola compartida',()=>{
  assert.equal(prepareLivePatientIntake({resume:true},'2026-12-12').resume,true);
  const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(page,/intake.resume&&!currentPatient&&modalRef.current!=="patient"/);
  const panel=readFileSync(new URL('../components/gpt-live-panel.tsx',import.meta.url),'utf8');
  assert.match(panel,/orchestratorRef.current.enqueue\(operationEpoch/);
  assert.match(panel,/!orchestratorRef.current.isCurrent\(operationEpoch\)/);
});
