// Panel real, señal acústica sintética, GPT-Live y transcriptor simulados. Sin datos ni escrituras reales.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {liveDictationBridge} from './lib/live-dictation-bridge';
 import {createRoot} from 'react-dom/client';
 const plan={found:true,ready:true,reviewId:'fixture',revision:'rev1',patientName:'Ficha Ficticia',clinicalDate:'2026-12-24',title:'Control',body:'Relato de prueba',changes:{},message:'Propuesta'};
 window.savedWrites=0;
 liveDictationBridge.register({patientId:101,isOpen:()=>false,
   prepare:async()=>({prepared:true,shown:false,saved:false,message:'Propuesta'}),
   plan:()=>({...plan,ready:window.savedWrites===0}),
   save:async request=>{
     if(!request.isCurrent()||request.canCommit?.()===false)throw Error('guardia');
     if(window.savedWrites)throw Error('duplicado');
     if(request.patientId!==101||request.reviewId!=='fixture'||request.revision!=='rev1')throw Error('destino');
     window.savedWrites++;
     return {saved:true,verified:true,patientId:101};
   }});
 const root=createRoot(document.querySelector('#app'));
 window.showPatient=id=>root.render(<GptLivePanel floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:id}}/>);
 window.showPatient(101);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
try{
 for(const [profile,userAgent] of profiles.filter(p=>!process.env.PROFILE||p[0]===process.env.PROFILE))for(const [answer,scenario] of [["Sí","recover"],["Sí, no guardes","recover"],["Sí","native"],["Sí","switch"],["Sí","conflict"],["Sí","local-new"],["Sí","patient"],["Sí","busy"],["Sí","quota"]].filter(p=>!process.env.SCENARIO||p[1]===process.env.SCENARIO)){
  let uploads=0;
  const page=await browser.newPage({userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(10000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   const args=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/audio-transcription"){
     if(request.method()==="DELETE")return route.fulfill({json:{cancelled:true}});
     uploads++;
     const body=request.postDataBuffer();
     assert.ok(body.includes(Buffer.from("RIFF"))&&body.includes(Buffer.from("WAVE")),"audio WAV del mismo tramo");
     if(scenario==="busy"&&uploads===1)return route.fulfill({status:429,json:{code:"audio_busy"}});
     if(scenario==="quota")return route.fulfill({status:429,json:{limiteIa:true}});
     if(scenario==="switch"||scenario==="patient")await new Promise(r=>setTimeout(r,1000));
     return route.fulfill({json:{text:answer}});
   }
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines:null}});
   if(path==="/api/live/action"&&args.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   // Web Audio real; senoidal de laboratorio sin contenido clínico. La transcripción se simula.
   // Crear el grafo dentro del gesto para WebKit (la captura no usa el micrófono físico).
   const createLabGraph=()=>{
     if(window.testMic)return window.testMic;
     const ctx=new AudioContext();void ctx.resume().catch(()=>{});
     const oscillator=ctx.createOscillator(),gain=ctx.createGain(),mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
     gain.gain.value=0;oscillator.connect(gain);gain.connect(mic);oscillator.start();
     window.voiceGain=gain;window.testRemote=remote.stream;window.testAudio=ctx;window.testMic=mic.stream;
     return mic.stream;
   };
   document.addEventListener("click",createLabGraph,{once:true,capture:true});
   Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>createLabGraph(),configurable:true});
   window.RTCPeerConnection=class extends EventTarget {
    iceGatheringState="complete";addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track}}}}close(){}
    createOffer(){return {sdp:"v=0"}}setLocalDescription(d){this.localDescription=d}
    createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));c.send=s=>{
     const e=JSON.parse(s);
     if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),50);
     if(e.item?.type==="function_call_output")window.receipt=JSON.parse(e.item.output);
    };return c}
    setRemoteDescription(){this.ontrack?.({streams:[testRemote],track:testRemote.getAudioTracks()[0]});mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true}
   };
  });
  await page.addScriptTag({content:app.text});
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  try{await page.waitForFunction(()=>window.live);}catch(e){console.log("Startup",await page.locator("body").innerText(),errors);throw e;}
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const received=()=>mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    const words=()=>{mock.emit({type:"session.input_transcript.delta",delta:text});if(!options.partialOnly)mock.emit({type:"session.input_transcript.done",transcript:text});};
    if(options.earlyPartial)mock.emit({type:"session.input_transcript.delta",delta:"Sí"});
    else if(!options.late)words();
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    received();
    if(options.earlyPartial&&!options.partialOnly)setTimeout(()=>mock.emit({type:"session.input_transcript.done",transcript:text}),200);
    else if(options.late&&!options.earlyPartial)setTimeout(words,200);
   },{id,item,text,options});
   await page.waitForFunction(()=>!!window.receipt);
   const result=await page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
   return result;
  };
  try{
   const found=await call("find_patient",{fullName:"Ficha Ficticia"},"Evoluciona a Ficha Ficticia");
   assert.equal(found.matchCount,1,JSON.stringify(found));
   const plan=await call("get_clinical_review_plan",{patientId:101,reviewId:"fixture"},"Revisa la evolución");
   assert.ok(plan.saveOffer?.confirmationId,JSON.stringify(plan));
   await page.waitForTimeout(600);
   const args={patientId:101,reviewId:"fixture",revision:"rev1",confirmationId:plan.saveOffer.confirmationId};
   await page.evaluate(()=>{voiceGain.gain.value=.15});await page.waitForTimeout(280);
   await page.evaluate(()=>mock.emit({type:"session.input_transcript.delta",delta:"Sí",item_id:"answer"}));
   await page.waitForTimeout(170);await page.evaluate(()=>{voiceGain.gain.value=0});
   if(scenario==="native"){
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Sí",item_id:"answer"}));
     await page.waitForTimeout(1300);
   }
   // Crear la llamada cuando el fragmento ya llegó, o tras la recuperación para probar la confirmación exacta.
   if(scenario==="conflict"){
     await page.waitForTimeout(1800);
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Sí, pero no guardes",item_id:"answer"}));
   }
   if(scenario==="local-new"){
     await page.waitForTimeout(1800);
     await page.evaluate(()=>{voiceGain.gain.value=.15});
     await page.waitForTimeout(250);
   }
   if(scenario==="patient"){
     await page.waitForTimeout(1300);
     await page.evaluate(()=>window.showPatient(202));
     await page.waitForTimeout(150);
   }
   if(scenario==="switch"){
     await page.waitForTimeout(1300);
     await page.evaluate(()=>{mock.emit({type:"input_audio_buffer.speech_started",item_id:"next"});mock.emit({type:"session.input_transcript.delta",delta:"No, abre otra ficha",item_id:"next"});});
   }
   await page.evaluate(({args})=>{
     window.receipt=null;
     mock.emit({type:"response.event",event:{type:"response.created",response:{id:"save"}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"save",item:{type:"function_call",call_id:"save",name:"save_clinical_review",arguments:JSON.stringify(args)}}});
   },{args});
   await page.waitForFunction(()=>!!window.receipt,{},{timeout:15000});
   const result=await page.evaluate(()=>window.receipt);
   const writes=await page.evaluate(()=>window.savedWrites);
   assert.equal(writes,answer==="Sí"&&["recover","native","busy"].includes(scenario)?1:0,JSON.stringify(result));
   if(scenario==="native")assert.equal(uploads,0);
   else assert.equal(uploads,scenario==="busy"?2:1,"solo se reintenta un rechazo explícito de reserva");
   if(writes){
     await page.evaluate(({args})=>{
       mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"save",item:{type:"function_call",call_id:"again",name:"save_clinical_review",arguments:JSON.stringify(args)}}});
     },{args});
     await page.waitForTimeout(500);
     assert.equal(await page.evaluate(()=>window.savedWrites),1);
   }
   assert.deepEqual(errors,[]);
   console.log("OK perfil",profile,"/ caso",scenario,"/ respuesta simulada",answer,"/ subidas",uploads,"/ guardados",writes);
  }finally{await page.close()}
 }
}finally{await browser.close()}
