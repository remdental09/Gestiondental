import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { acquireAudioLease, releaseAudioLease, withAudioLease, NIZA_RECOVERY_LEASE_MS, AudioLeaseError, cancelAudioRecovery, recoveryLeaseToken, purgeAudioRecoveryCancellations } from '../lib/dictation/audio-lease.ts';
import { recordingSeconds } from '../lib/dictation/audio-policy.ts';

test('two workers compete atomically; expiry recovers a crash and stale cleanup cannot unlock a successor', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../drizzle/0048_audio_transcription_leases.sql', import.meta.url), 'utf8'));
  const worker = () => ({ prepare: sql => ({ bind: (...args) => ({
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => sqlite.prepare(sql).run(...args),
  }) }) });
  const a = worker(), b = worker();
  try {
    assert.deepEqual(await Promise.all([acquireAudioLease(a, 'owner', 'a', 1000), acquireAudioLease(b, 'owner', 'b', 1000)]), [true, false]);
    assert.equal(await acquireAudioLease(b, 'other', 'c', 1000), true);
    assert.equal(await acquireAudioLease(b, 'owner', 'b', 121000), true);
    await releaseAudioLease(a, 'owner', 'a');
    assert.equal(await acquireAudioLease(a, 'owner', 'd', 121001), false);
    await releaseAudioLease(b, 'owner', 'b');
    assert.equal(await acquireAudioLease(a, 'owner', 'd', 121002), true);
  } finally { sqlite.close(); }
});

test('recorded duration is independent of compression; legacy clients and invalid metadata are explicit', () => {
  assert.equal(recordingSeconds('60000', 500), 60);
  assert.equal(recordingSeconds('60000', 500000), 60);
  assert.equal(recordingSeconds(null, 8000), 1);
  for (const value of ['', 'NaN', '-1', 'Infinity', '250001', new Blob(['10'])]) assert.throws(() => recordingSeconds(value, 8000));
});

function leaseRig(){
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../drizzle/0048_audio_transcription_leases.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('../drizzle/0086_audio_recovery_cancellations.sql',import.meta.url),'utf8'));
  const retained=[];let pauseAcquire,releaseFailures=0,started=0;
  const db={prepare:sql=>({bind:(...args)=>({
    first:async()=>{assert.ok(retained.length,'retención registrada antes del INSERT');const row=sqlite.prepare(sql).get(...args)??null;if(pauseAcquire&&sql.startsWith('INSERT'))await pauseAcquire;return row;},
    run:async()=>{if(releaseFailures-->0)throw Error('D1 transient');return sqlite.prepare(sql).run(...args);}
  })})};
  const enter=(token,signal,work,owner='owner',recovery=false)=>withAudioLease({db,owner,token,signal,retain:p=>retained.push(p),leaseMs:NIZA_RECOVERY_LEASE_MS,recovery,work:async s=>{started++;return work(s);}});
  return {db,sqlite,retained,enter,holdAcquire:p=>pauseAcquire=p,failRelease:()=>releaseFailures=1,rows:()=>sqlite.prepare('SELECT token FROM audio_transcription_leases').all(),get started(){return started}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('cancelar el cliente retiene la limpieza y permite otra orden sin esperar el vencimiento',async()=>{
  const a=leaseRig();const first=new AbortController(),next=new AbortController();
  try{
    const old=a.enter('old',first.signal,signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true})));const check=assert.rejects(old,{name:'AbortError'});
    await tick();assert.equal(a.rows()[0].token,'old');
    await assert.rejects(a.enter('collision',next.signal,async()=>{throw Error('should never run');}),e=>e instanceof AudioLeaseError&&e.kind==='busy');
    first.abort();await Promise.all(a.retained);await check;assert.equal(a.rows().length,0);
    assert.equal(await a.enter('new',next.signal,async()=> 'done'),'done');assert.equal(a.started,2);assert.equal(a.rows().length,0);
  }finally{a.sqlite.close();}
});
test('cancelación durante la adquisición: no envía audio al proveedor, limpia el token aunque llegó tarde',async()=>{
  const a=leaseRig();const first=new AbortController();let release;const pending=new Promise(r=>release=r);a.holdAcquire(pending);
  try{
    const job=a.enter('race',first.signal,async()=>{throw Error('never reached');});const check=assert.rejects(job,{name:'AbortError'});
    await tick();assert.equal(a.rows()[0].token,'race');first.abort();release();await Promise.all(a.retained);await check;
    assert.equal(a.started,0);assert.equal(a.rows().length,0);
  }finally{a.sqlite.close();}
});
test('un fallo de limpieza de D1 no deja una reserva de rescate huérfana si el segundo intento prospera',async()=>{
  const a=leaseRig();try{a.failRelease();assert.equal(await a.enter('retry',new AbortController().signal,async()=>42),42);assert.equal(a.rows().length,0);}finally{a.sqlite.close();}
});
test('un rechazo de retención no inicia la reserva; otra cuenta no comparte el bloqueo',async()=>{
  const a=leaseRig();try{
    assert.throws(()=>withAudioLease({db:a.db,owner:'owner',token:'never',signal:new AbortController().signal,retain:()=>{throw Error('no context');},work:async()=>true}),/no context/);
    await tick();assert.equal(a.rows().length,0);
    const c=new AbortController();const held=a.enter('a',c.signal,s=>new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true})));const check=assert.rejects(held,{name:'AbortError'});await tick();
    assert.equal(await a.enter('b',new AbortController().signal,async()=>true,'other'),true);assert.equal(a.rows()[0].token,'a');c.abort();await check;
  }finally{a.sqlite.close();}
});
test('cancelación explícita antes del INSERT: no adquiere ni envía el audio aunque la petición llegue después',async()=>{
 const a=leaseRig(),token=recoveryLeaseToken(crypto.randomUUID());try{
  await cancelAudioRecovery(a.db,'owner',token);
  await assert.rejects(a.enter(token,new AbortController().signal,async()=>{throw Error('never reached');},'owner',true),e=>e.kind==='cancelled');
  assert.equal(a.started,0);assert.equal(a.rows().length,0);
  assert.equal(await a.enter(token,new AbortController().signal,async()=>true,'other',true),true,'otra cuenta no comparte la marca');
  await purgeAudioRecoveryCancellations(a.db,Date.now()+46_000);assert.equal(a.sqlite.prepare('SELECT count(*) AS n FROM audio_recovery_cancellations').get().n,0);
 }finally{a.sqlite.close();}
});
test('cancelación explícita sin señal nativa libera solo su token, detiene el trabajo antiguo y no borra al sucesor',async()=>{
 const a=leaseRig(),oldToken=recoveryLeaseToken(crypto.randomUUID()),newToken=recoveryLeaseToken(crypto.randomUUID());
 try{
  const old=a.enter(oldToken,new AbortController().signal,s=>new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true})),'owner',true);const oldRejected=assert.rejects(old);
  await tick();assert.equal(a.rows()[0].token,oldToken);
  await cancelAudioRecovery(a.db,'other',oldToken);assert.equal(a.rows()[0].token,oldToken);
  await cancelAudioRecovery(a.db,'owner',oldToken);assert.equal(a.rows().length,0);
  let finish;const next=a.enter(newToken,new AbortController().signal,()=>new Promise(resolve=>finish=resolve),'owner',true);await tick();assert.equal(a.rows()[0].token,newToken);
  await oldRejected;assert.equal(a.rows()[0].token,newToken);finish('new');assert.equal(await next,'new');assert.equal(a.rows().length,0);
 }finally{a.sqlite.close();}
});
