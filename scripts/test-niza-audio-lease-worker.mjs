// Worker real local (workerd/Miniflare + D1 efímera), transcriptor simulado. Sin credenciales ni fichas.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {Miniflare}=require('miniflare');
const {build}=require('esbuild');
const {outputFiles:[worker]}=await build({stdin:{contents:`
 import {withAudioLease,AudioLeaseError,NIZA_RECOVERY_LEASE_MS,NIZA_RECOVERY_SERVER_TIMEOUT_MS,cancelAudioRecovery,recoveryLeaseToken} from './lib/dictation/audio-lease.ts';
 export default {async fetch(request,env,ctx){
  const u=new URL(request.url),id=u.searchParams.get('id'),token=recoveryLeaseToken(id),owner='fixture-owner';
  if(request.method==='DELETE'){const job=cancelAudioRecovery(env.DB,owner,token);ctx.waitUntil(job.catch(()=>{}));await job;return Response.json({cancelled:true});}
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(NIZA_RECOVERY_SERVER_TIMEOUT_MS)]);
  try{
   return await withAudioLease({db:env.DB,owner,token,signal,retain:p=>ctx.waitUntil(p),leaseMs:NIZA_RECOVERY_LEASE_MS,recovery:true,work:async signal=>{
    if(u.searchParams.has('hold'))await new Promise((resolve,reject)=>{let timer=setTimeout(resolve,5000);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true});});
    return Response.json({text:'Sí, guárdalo',id});
   }});
  }catch(e){return Response.json({code:e instanceof AudioLeaseError&&e.kind==='busy'?'audio_busy':'cancelled'},{status:e instanceof AudioLeaseError&&e.kind==='busy'?429:499});}
 }};`,loader:'ts',resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
// Binary local está fijado a 2026-05-22. La bandera de señal es idéntica a producción.
const mf=new Miniflare({modules:true,script:worker.text,compatibilityDate:'2026-05-22',compatibilityFlags:['enable_request_signal'],d1Databases:{DB:'fixture-lease'}});
try{
 const db=await mf.getD1Database('DB');
 for(const f of ['0048_audio_transcription_leases.sql','0086_audio_recovery_cancellations.sql'])for(const statement of readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8').split('--> statement-breakpoint'))await db.exec(statement.replace(/\n/g,' ').trim());
 const base=await mf.ready;
 const row=()=>db.prepare('SELECT token FROM audio_transcription_leases').first();
 const waitFor=async(predicate,limit=2000)=>{const start=Date.now();while(Date.now()-start<limit){if(await predicate())return Date.now()-start;await new Promise(r=>setTimeout(r,30));}throw Error('No se verificó a tiempo la condición de la reserva.');};
 const url=(id,hold=false)=>new URL('/transcribe?id='+id+(hold?'&hold=1':''),base);
 const original=crypto.randomUUID(),collision=crypto.randomUUID(),successor=crypto.randomUUID(),early=crypto.randomUUID();
 const c=new AbortController();const begin=fetch(url(original,true),{signal:c.signal});const aborted=assert.rejects(begin,{name:'AbortError'});
 await waitFor(async()=> (await row())?.token==='niza:'+original);
 const busy=await fetch(url(collision));assert.equal(busy.status,429);assert.equal((await busy.json()).code,'audio_busy');
 const started=Date.now();c.abort();await aborted;
 // El proxy de Miniflare no propaga necesariamente el cierre. La orden explícita sí lo hace.
 const cancel=await fetch(url(original),{method:'DELETE'});assert.equal(cancel.status,200);const elapsed=await waitFor(async()=>!(await row()));
 const next=await fetch(url(successor));assert.equal(next.status,200);assert.equal((await next.json()).id,successor);assert.equal(await row(),null);
 assert.equal((await fetch(url(early),{method:'DELETE'})).status,200);assert.equal((await fetch(url(early))).status,499);assert.equal(await row(),null);
 console.log(JSON.stringify({result:'OK',cleanupAndNextMs:Date.now()-started,leasePollMs:elapsed,activeConcurrentStatus:429,nextStatus:200,cancelBeforeAcquireStatus:499,realWorker:true,provider:'simulado'}));
}finally{await mf.dispose();}
