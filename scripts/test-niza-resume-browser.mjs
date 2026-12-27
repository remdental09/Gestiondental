// Ejecutar con Playwright y CHROMIUM. El canal y las frases son controles de laboratorio.
// La secuencia de cinco herramientas sí procede del PC. No se reconstruye voz ausente.
// Todas las solicitudes se interceptan. No hay fichas ni servicios clínicos.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright");
const {build}=createRequire(require.resolve("wrangler"))("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 const view={section:'Imaginología'};
 const navigate=nav=>{view.section=nav.section;document.querySelector("main button").textContent=nav.section;
    return {shown:true,message:"Vista actualizada"}};
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)}
    floating recordsReady onNavigate={navigate} screen={view}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-26T12:00:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
const phone={viewport:{width:390,height:850},isMobile:true,hasTouch:true};
const profiles=[
 ["PC",{userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",viewport:{width:1280,height:850}}],
 ["Android",{userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",...phone}],
 ["iPhone",{userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",...phone}]
];

import rows from '../tests/fixtures/niza-resume-396e2857.json' with {type:"json"};
try{for(const [profile,options] of profiles){
 const page=await browser.newPage(options);
 const events=[];
 const errors=[];page.setDefaultTimeout(20000);
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path==="/api/live/operations"){
   const batch=route.request().postDataJSON();
   events.push(...batch);
   return route.fulfill({json:{recorded:true,receipts:batch.map(({id,result})=>({id,result}))}});
 }
 if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width"><main style="height:4500px"><button>Imaginología</button></main><div id="app"></div>'});
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true,engines:null}});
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
     const out=ctx.createGain();out.gain.value=0;oscillator.connect(out);out.connect(remote);window.questionGain=out;
     window.voiceGain=gain;window.testRemote=remote.stream;window.testAudio=ctx;window.testMic=mic.stream;
     return mic.stream;
   };
   document.addEventListener("click",createLabGraph,{once:true,capture:true});
   const devices=navigator.mediaDevices;
   Object.defineProperty(devices,"getUserMedia",{value:async()=>createLabGraph(),configurable:true});
   Object.defineProperty(navigator,"mediaDevices",{value:devices,configurable:true});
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
   await page.waitForFunction(()=>window.live);

 await page.waitForTimeout(500);
 await page.evaluate(()=>window.scrollTo(0,0));let seq=0;
 async function call(name,args={},voice='',final=false) {
  let id='t'+ ++seq;
  await page.evaluate(({name,args,voice,final,id})=>{
    window.receipt=null;
    if(voice){
      mock.emit({type:'input_audio_buffer.speech_started',item_id:id});
      mock.emit({type:'session.input_transcript.delta',delta:voice,item_id:id,event_id:id+'d'});
      if(final)mock.emit({type:'session.input_transcript.done',transcript:voice,item_id:id,event_id:id+'f'});
    }
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item:{type:"function_call",call_id:id,name,arguments:JSON.stringify(args)}}});
  },{name,args,voice,final,id});
  await page.waitForFunction(()=>!!window.receipt);
  const r=await page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return {section:document.querySelector('main button').textContent,blocked:receipt.blocked,done:receipt.done,stopped:receipt.stopped,view:!!receipt.view,y:scrollY,msg:receipt.message?.slice(0,90)}},id);
  console.log(profile,name,voice,JSON.stringify(r));return r;
 }
 const down={direction:'down',amount:'little'};
 for(const {tool} of rows){
   const r=await call(tool,tool==="scroll_screen"?down:tool==="open_section"?{section:"agenda"}:{});
   if(tool==="look_at_screen")assert(r.view&&!r.blocked);
   if(tool==="scroll_screen")assert(r.blocked&&r.y===0);
   if(tool==="stop_ui_actions")assert(r.stopped);
   if(tool==="open_section")assert(r.blocked&&r.section==="Imaginología");
 }
 const resumed=await call('scroll_screen',down,'Sigue bajando');
 assert(resumed.y>0&&!resumed.blocked);
 const stop=await call('stop_ui_actions',{},'Detente',true);assert(stop.stopped);
 const blocked=await call('scroll_screen',down);assert(blocked.blocked&&blocked.y===resumed.y);
 const again=await call('scroll_screen',down,'Continúa',true);
 assert(again.y>blocked.y&&!again.blocked);
 await call("stop_ui_actions",{},"Detente",true);
 // Reproducir una causa posible de d26247fc. El canal deja de estar disponible
 // entre la recepción y la microtarea de ejecución. La voz siguiente
 // es un control de laboratorio, sin una llamada de desplazamiento del modelo.
 const say=(id,voice,final=true)=>page.evaluate(({id,voice,final})=>{
    mock.emit({type:'input_audio_buffer.speech_started',item_id:id});
    mock.emit({type:'session.input_transcript.delta',delta:voice,item_id:id,event_id:id+'d'});
    if(final)mock.emit({type:'session.input_transcript.done',transcript:voice,item_id:id,event_id:id+'f'});
 },{id,voice,final});
 await page.evaluate(()=>{
   mock.emit({type:"response.event",event:{type:"response.created",response:{id:"drop"}}});
   mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"drop",item:{type:"function_call",call_id:"drop",name:"list_buttons",arguments:"{}"}}});
   mock.readyState="closing";
 });
 await page.waitForTimeout(200);
 await page.evaluate(()=>{mock.readyState="open";mock.emit({type:"response.event",event:{type:"response.done",response:{id:"drop"}}})});
 await say('deny','No continúes');
 await page.waitForTimeout(1100);
 assert.equal(await page.evaluate(()=>scrollY),again.y);
 await say('resume','Continúa',profile!=="Android");
 await page.waitForFunction(y=>scrollY>y,again.y,{timeout:3500});
 await page.waitForTimeout(650);
 const y=await page.evaluate(()=>scrollY);
 console.log(profile,"Continúa sin segunda llamada",again.y,y);
 const late=await call("scroll_screen",down);
 assert.equal(late.y,y);
 assert.equal(late.done,true);
 const opposite=await call("scroll_screen",{direction:"up"});
 assert.equal(opposite.y,y);
 assert.equal(opposite.done,false);
 await call("stop_ui_actions",{},"Detente",true);
 await say("repeated","Continúa");
 await say("override","Detente");
 await page.waitForTimeout(750);
 assert.equal(await page.evaluate(()=>scrollY),y);
 await call("stop_ui_actions",{},"Detente",true);
 // El final llega después de estabilizar el parcial, antes del paso local.
 await say("correction","Continúa",false);
 await page.waitForTimeout(1050);
 await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Continúa subiendo",item_id:"correction",event_id:"correctionf"}));
 await page.waitForTimeout(650);
 assert.equal(await page.evaluate(()=>scrollY),y);
 const corrected=await call("scroll_screen",{direction:"up",amount:"little"});
 assert(corrected.y<y&&corrected.done);
 await call("stop_ui_actions",{},"Detente",true);
 const newSection=await call("open_section",{section:"Inicio"},"Muéstrame inicio en pantalla",true);
 assert(!newSection.blocked&&newSection.section==="Inicio");
 const lost=events.find(e=>e.tool==="list_buttons"&&e.result==="interrupted");
 assert.equal(lost?.signal,"connection",JSON.stringify(events.map(e=>[e.tool,e.result,e.signal]).slice(-20)));
 assert.deepEqual(errors,[]);await page.close();
}}finally{await browser.close()}
