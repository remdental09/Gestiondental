// Panel real, voz y revisor simulados: la orden de guardar ya aceptada resiste ruido mientras se relee la ficha,
// y la llamada de Niza basta tras una respuesta que no niega ni corrige, aunque no llegue el cierre de la transcripción. Ninguna ficha ni escritura externa.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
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
     if(!request.isCurrent()||request.canCommit?.()===false)return {saved:false,blocked:true,reason:'previo'};
     // La relectura real de la ficha tardó 6 s en el recorrido del 26 de diciembre.
     window.saving=true;await new Promise(done=>setTimeout(done,2500));await request.settle?.();
     if(!request.isCurrent()||request.canCommit?.()===false)return {saved:false,blocked:true,reason:'stale_turn'};
     if(window.savedWrites)throw Error('duplicado');
     if(request.patientId!==101||request.reviewId!=='fixture'||request.revision!=='rev1')throw Error('destino');
     window.savedWrites++;
     return {saved:true,verified:true,patientId:101};
   }});
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
try{
 const cases=[
  {name:"silencio",answer:"Sí, guárdala",during:[],writes:1},
  {name:"ruido sin palabras",answer:"Sí, guárdala",during:["ruido"],writes:1},
  {name:"«gracias»",answer:"Sí, guárdala",during:["Gracias"],writes:1},
  {name:"«no, espera»",answer:"Sí, guárdala",during:["No, espera"],writes:0},
  {name:"«no la guardes» y luego «gracias»",answer:"Sí, guárdala",during:["No la guardes","Gracias"],writes:0},
  {name:"«corrige la pieza»",answer:"Sí, guárdala",during:["Corrige la pieza"],writes:0},
  {name:"ruido justo antes de guardar",answer:"Sí, guárdala",before:true,during:[],writes:1},
  {name:"orden sin cierre",answer:"Guárdala",partialOnly:true,during:[],writes:1},
  {name:"«sí» suelto sin cierre",answer:"Sí",partialOnly:true,during:[],writes:1},
  {name:"otras palabras sin cierre",answer:"Está perfecto así, déjala guardada nomás",partialOnly:true,during:[],writes:1},
  {name:"corrección sin cierre",answer:"Sí, pero cambia la pieza",partialOnly:true,during:[],writes:0},
  {name:"pregunta en vez de respuesta",answer:"¿Qué pieza anotaste?",during:[],writes:0},
  {name:"negativa sin cierre",answer:"No la guardes",partialOnly:true,during:[],writes:0},
 ];
 let failed=0;
 await Promise.all(profiles.map(async([profile,userAgent])=>{for(const {name,answer,partialOnly=false,before=false,during,writes:expected} of cases){
  const page=await browser.newPage({userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(25000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   const args=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines:null}});
   if(path==="/api/live/action"&&args.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   window.RTCPeerConnection=class extends EventTarget {
    iceGatheringState="complete";addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track}}}}close(){}
    createOffer(){return {sdp:"v=0"}}setLocalDescription(d){this.localDescription=d}
    createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));c.send=s=>{
     const e=JSON.parse(s);
     if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),50);
     if(e.item?.type==="function_call_output")window.receipt=JSON.parse(e.item.output);
    };return c}
    setRemoteDescription(){mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true}
   };
  });
  await page.addScriptTag({content:app.text});
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  await page.waitForFunction(()=>window.live);
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const received=()=>mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    const words=()=>{mock.emit({type:"session.input_transcript.delta",delta:text});if(!options.partialOnly)mock.emit({type:"session.input_transcript.done",transcript:text});};
    if(options.earlyPartial)mock.emit({type:"session.input_transcript.delta",delta:"Sí"});
    else if(!options.late)words();
    if(options.before){mock.emit({type:"input_audio_buffer.speech_started",item_id:"ruido"});setTimeout(()=>mock.emit({type:"input_audio_buffer.speech_stopped",item_id:"ruido"}),300);}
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
   const saving=call("save_clinical_review",{patientId:101,reviewId:"fixture",revision:"rev1",confirmationId:plan.saveOffer.confirmationId},answer,{late:!before,before,partialOnly});
   if(during.length){
    await page.waitForFunction(()=>window.saving);
    await page.evaluate(words=>{for(const [index,text] of words.entries()){
     const item_id="nuevo"+index;
     mock.emit({type:"input_audio_buffer.speech_started",item_id});
     if(text!=="ruido"){mock.emit({type:"session.input_transcript.delta",item_id,delta:text});}
    }},during);
   }
   const result=await saving;
   const writes=await page.evaluate(()=>window.savedWrites);
   assert.deepEqual(errors,[]);
   const ok=writes===expected;if(!ok)failed++;
   console.log(ok?"OK":"FALLA",profile,"/",name,"/ escrituras simuladas",writes,ok?"":JSON.stringify(result).slice(0,300));
  }finally{await page.close()}
 }}));
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close()}
