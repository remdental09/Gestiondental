// Chromium real, micrófono y salida simulados, transcriptor real, almacenamiento en memoria.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {transcribeDentalAudio} from '../lib/dictation/openai-transcription.ts';
import {runBudgetSave,takeBudgetPriceConfirmation} from '../lib/niza-budget-save.ts';
import {askVoiceConfirmation,takeVoiceConfirmation} from '../lib/live-voice-confirm.ts';
import {priceQuestion} from '../lib/niza-budget-audio.ts';
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
try{
 const page=await browser.newPage();
 const source=ts.transpile(await readFile('lib/niza-budget-audio.ts','utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext});
 let uploads=0;
 await page.route('**/*',async route=>{
  const req=route.request();
  if(req.url()==='https://lab.invalid/')return route.fulfill({contentType:'text/html',body:'<html></html>'});
  if(req.url()==='https://lab.invalid/audio.js')return route.fulfill({contentType:'text/javascript',body:source});
  if(req.url()!=='https://lab.invalid/api/audio-transcription')return route.abort();
  const form=await new Response(req.postDataBuffer(),{headers:{'Content-Type':req.headers()['content-type']}}).formData();
  const result=await transcribeDentalAudio(form.get('audio'),process.env.OPENAI_LIVE_TEST_API_KEY,{vocabulary:'base'});
  assert.ok(result.text.trim());uploads++;
  await route.fulfill({json:{text:result.text}});
 });
 await page.goto('https://lab.invalid/');
 for(const [key,yes] of [['BUDGET_LAB_NO_WAV',false],['BUDGET_LAB_YES_WAV',true]]){
  const wav=(await readFile(process.env[key])).toString('base64');
  const text=await page.evaluate(async wav=>{
   const {watchBudgetAnswer,priceQuestion}=await import('/audio.js');
   const ctx=new AudioContext(),mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
   const src=ctx.createBufferSource();src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(wav),c=>c.charCodeAt(0)).buffer);
   src.connect(mic);
   const capture=watchBudgetAnswer(mic.stream,remote.stream,()=>true);
   const tone=ctx.createOscillator();tone.connect(remote);tone.start();tone.stop(ctx.currentTime+0.5);
   capture.output(priceQuestion);
   await new Promise(r=>setTimeout(r,1100));
   await new Promise(r=>{src.onended=r;src.start();});
   const answer=await capture.take();capture.cancel();await ctx.close();return answer;
  },wav);
  assert.equal(!!text,yes);
  const args={draftId:'test',patientId:7,revision:'r1',allowUndefinedValues:true};
  const {confirmationId}=askVoiceConfirmation('save_budget_draft',args,priceQuestion);
  const writes=[];
  for(let i=0;i<2;i++){
   const confirmed=takeBudgetPriceConfirmation(text,!!text,{...args,turn:0},args,1,true,()=>takeVoiceConfirmation('save_budget_draft',{...args,confirmationId}));
   if(!confirmed)continue;
   await runBudgetSave({text:()=>text,supplied:args,activePatient:7,current:()=>true,confirmed,handler:async(name,data)=>{
    if(name==='get_budget_draft')return {ok:true,...args};
    assert.equal(name,'save_budget_draft');writes.push(data);return {ok:true,saved:true,verified:true};
   }});
  }
  assert.deepEqual(writes,yes?[args]:[]);
  console.log('PASS synthetic browser audio',key,'writes',writes.length);
 }
 assert.equal(uploads,2);
}finally{await browser.close();}
