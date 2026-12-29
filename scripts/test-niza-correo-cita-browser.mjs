// Correo de una cita por voz: panel real, transporte Live y envíos interceptados. Frases, cita y correo de laboratorio.
// Reproduce la forma del recorrido 25c61228 (29-dic-2026): pregunta, respuesta leída como negativa y dos órdenes bloqueadas.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=createRequire(require.resolve("vite/package.json"))("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Agenda'}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-29T21:15:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]
];
const tool="send_appointment_email",day="2099-07-07",args={agendaRef:"app:13",patientId:42,day,time:"10:00"};
const preview={eventId:-13,patientId:42,startAt:day+"T14:00:00Z",email:"prueba@example.invalid",from:"clinica@example.invalid",patientName:"Prueba Ficticia",day,time:"10:00",previousSentAt:null};
// Cada paso es una llamada de Niza: lo oído antes («say»), si repite el código de la pregunta («id») y qué debe pasar.
const ask={say:"Mándaselo",expect:"ask"},vague={say:"Envíale el correo",expect:"ask"},whole={say:"Envíale la confirmación de la cita por correo",final:true};
const cases=[
 {name:"recorrido 25c61228",steps:[vague,{say:"No, envíala",id:true,expect:"again"},{say:"Sí, envíala",id:true,expect:"sent"}]},
 {name:"insiste sin código",steps:[vague,{say:"No, envíala",expect:"again"},{say:"Envíaselo",expect:"sent"}]},
 {name:"orden sin nombrar el correo",steps:[ask,{say:"Sí",id:true,expect:"sent"}]},
 {name:"te dije que lo envíes",steps:[vague,{say:"Te dije que lo envíes",id:true,expect:"sent"}]},
 {name:"cola tras aceptar",steps:[vague,{say:"Sí, envíalo",id:true,later:"Gracias, muy amable",expect:"sent"}]},
 {name:"ruido tras aceptar",steps:[vague,{say:"Sí, envíalo",id:true,noise:true,expect:"sent"}]},
 {name:"no después de aceptar",steps:[vague,{say:"Sí, envíalo",id:true,later:"No, espera",expect:"none"}]},
 {name:"cambia el momento tras aceptar",steps:[vague,{say:"Sí",id:true,later:"Envíalo mañana",expect:"none"}]},
 {name:"cambia el canal tras aceptar",steps:[vague,{say:"Sí",id:true,later:"Envíalo por WhatsApp",expect:"none"}]},
 {name:"solo el canal tras aceptar",steps:[vague,{say:"Sí",id:true,later:"Por WhatsApp",expect:"none"}]},
 {name:"no pegado al sí",steps:[vague,{say:"Sí",id:true,later:"No lo envíes",expect:"none"}]},
 {name:"negativa",steps:[vague,{say:"No lo envíes",id:true,expect:"none"},{say:"",id:true,expect:"none"}]},
 {name:"negativa y nueva orden",steps:[vague,{say:"No",id:true,expect:"none"},{say:"Envíaselo",expect:"ask"},{say:"Sí",id:true,expect:"sent"}]},
 {name:"otro canal",steps:[vague,{say:"Envíalo por WhatsApp",id:true,expect:"none"}]},
 {name:"otro momento",steps:[vague,{say:"Envíalo mañana",id:true,expect:"none"}]},
 {name:"otro destino",steps:[vague,{say:"Sí, pero a otro correo",id:true,expect:"none"}]},
 {name:"sin respuesta",steps:[vague,{say:"",id:true,expect:"none"},{say:"",expect:"none"}]},
 {name:"orden con ruido, sin respuesta",steps:[ask,{say:"",noise:true,expect:"none"}]},
 {name:"otra cita",steps:[vague,{say:"Sí",id:true,change:{time:"11:00"},expect:"none"}]},
 // 29-dic-2026, 20:12, iPhone: la orden pasó, la cita respondió y el envío falló sin preguntar.
 {name:"hora equivocada: pregunta con la real",steps:[{...whole,change:{time:"11:00"},expect:"ask",asks:"a las 10:00"},{say:"Sí",id:true,change:{time:"11:00"},expect:"sent"}]},
 {name:"hora equivocada y negativa",steps:[{...whole,change:{time:"11:00"},expect:"ask"},{say:"No",id:true,change:{time:"11:00"},expect:"none"}]},
 {name:"otra ficha",steps:[{...whole,change:{patientId:43},expect:"none"}]},
 {name:"orden completa",steps:[{...whole,expect:"sent"}]},
 {name:"por favor mientras comprueba",steps:[{...whole,later:" por favor",expect:"sent"}]},
 {name:"gracias mientras comprueba",steps:[{...whole,later:"Gracias",expect:"sent"}]},
 {name:"no espera mientras comprueba",steps:[{...whole,later:"No, espera",expect:"none"}]},
 {name:"mañana mientras comprueba",steps:[{...whole,later:"Mejor mañana",expect:"none"}]},
 {name:"no lo envíes de entrada",steps:[{say:"No le envíes el correo",expect:"none"}]},
];
let failures=0;
const run=async(profile,userAgent,spec)=>{
 const mobile=profile!=="PC",posts=[],errors=[];
 const page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
 page.setDefaultTimeout(20000);page.on("pageerror",e=>errors.push(e.message));
 const seen=[];
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines:null}});
   if(path==="/api/appointment-mail"){
    if(req.method()==="POST"){posts.push(req.postDataJSON());return route.fulfill({json:{delivery:"gmail_accepted"}});}
    await new Promise(resolve=>setTimeout(resolve,950));
    return route.fulfill({json:{preview}});
   }
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   const graph=()=>{
    if(window.testMic)return window.testMic;
    const ctx=new AudioContext();void ctx.resume().catch(()=>{});
    const mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
    window.testRemote=remote.stream;return window.testMic=mic.stream;
   };
   document.addEventListener("click",graph,{once:true,capture:true});
   const devices=navigator.mediaDevices;
   Object.defineProperty(devices,"getUserMedia",{value:async()=>graph(),configurable:true});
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
  await page.waitForFunction(()=>window.live&&window.testRemote);
  let seq=0,offer;
  for(const step of spec.steps){
   const id="response-"+(++seq),before=posts.length;
   const item={type:"function_call",name:tool,call_id:"call-"+seq,arguments:JSON.stringify({...args,...step.change,...(step.id&&offer?{confirmationId:offer.confirmationId}:{})})};
   // GPT-Live 1.2 no entrega el cierre de la frase: solo llegan trozos.
   await page.evaluate(({id,item,step})=>{
    window.receipt=null;
    const said=(name,text)=>{mock.emit({type:"input_audio_buffer.speech_started",item_id:name+id});if(text)mock.emit({type:"session.input_transcript.delta",delta:text,item_id:name+id});mock.emit({type:"input_audio_buffer.speech_stopped",item_id:name+id});};
    if(step.say)said("said-",step.say);
    if(step.final)mock.emit({type:"session.input_transcript.done",transcript:step.say,item_id:"said-"+id});
    setTimeout(()=>{
     mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
     if(step.later)setTimeout(()=>said("later-",step.later),350);
     if(step.noise)setTimeout(()=>said("noise-",""),350);
    },400);
   },{id,item,step});
   await page.waitForFunction(()=>!!window.receipt);
   const result=await page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
   seen.push([step.say,result]);
   const sent=posts.length-before;
   if(step.expect==="sent"){assert.equal(sent,1);assert.equal(result.verified,true);assert.equal(posts.at(-1).expected.email,preview.email);}
   else assert.equal(sent,0);
   if(step.expect==="ask"){assert.ok(result.confirmationId&&result.question&&!result.alreadyAsked);if(step.asks)assert.ok(result.question.includes(step.asks));offer=result;}
   if(step.expect==="again")assert.ok(result.message.includes(offer.question));
   if(result.question)await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta}),result.question);
   await page.waitForTimeout(300);
  }
  assert.deepEqual(errors,[]);
  console.log("OK",profile,spec.name);
 }catch(e){failures++;console.error("FALLA",profile,spec.name,String(e).split("\n")[0].slice(0,160),JSON.stringify(seen).slice(0,900),errors);}
 finally{await page.close();}
};
try{
 for(const [profile,userAgent] of profiles){
  if(process.env.PROFILE&&profile!==process.env.PROFILE)continue;
  for(let i=0;i<cases.length;i+=3)await Promise.all(cases.slice(i,i+3).map(spec=>run(profile,userAgent,spec)));
 }
 assert.equal(failures,0);
}finally{await browser.close();}
