// Panel y revisor reales en Android e iPhone; GPT-Live, búsqueda y motor simulados. Sin datos ni escrituras reales.
// Recorrido de Android del 26 de diciembre, 12:13: la ficha se encontró y luego se bloqueó al evolucionar una atención pasada,
// porque la frase decía «cita» o porque seguía activo un envío por correo. La hora dictada debe quedar en el texto.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {useState} from 'react';
 import {GptLivePanel} from './components/gpt-live-panel';
 import {ClinicalDictation} from './components/clinical-dictation';
 import {emptyOdontogram} from './app/clinical-data';
 import {structureTranscript} from './lib/dictation/proposal';
 import {createRoot} from 'react-dom/client';
 window.propose=text=>({engine:'laboratorio',model:'laboratorio',notice:null,aiError:null,proposal:structureTranscript(text)});
 const name='Alba Ejemplo',chart=emptyOdontogram();
 function App(){
  const [id,setId]=useState(0);
  return <><GptLivePanel taskScope={'a'.repeat(64)} floating recordsReady
    onNavigate={target=>{if(target.kind==='patient')setTimeout(()=>setId(target.patientId),20);return {shown:true,message:'ok'};}}
    onDocumentPatient={patientId=>({ok:true,patient:{id:patientId,name}})}
    screen={id?{section:'Pacientes',tab:'evoluciones',patient:name,patientId:id}:{section:'Inicio'}}/>
   {id>0&&<ClinicalDictation prominent professionalScope={'a'.repeat(64)} patientId={id} patientName={name} odontogram={chart} latestNote={null} persist={async()=>{window.writes=(window.writes||0)+1;throw Error('sin escrituras');}} onApplied={()=>{}}/>}</>;
 }
 createRoot(document.querySelector('#app')).render(<App/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-26T16:00:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
const past=new Date(Date.now()-3*86400000).toLocaleDateString("en-CA",{timeZone:"America/Santiago"});
const work=", le hice una restauración de resina en la pieza 3.6";
// before: frases anteriores. repeat: la primera búsqueda no se verifica y Niza repite find_patient.
const cases=[
 {name:"hoy, sin hora",say:"Evoluciona a Alba Ejemplo"+work},
 {name:"hace tres días a las diez",say:"Evoluciona a Alba Ejemplo de hace tres días a las diez"+work,date:past,time:"10:00"},
 {name:"dice «cita» sin «evoluciona»",say:"Alba Ejemplo tuvo cita hace tres días a las diez"+work,date:past,time:"10:00"},
 {name:"la cita en una segunda frase",before:["Quiero evolucionar a una paciente"],say:"Alba Ejemplo, la cita fue hace tres días a las diez"+work,date:past,time:"10:00"},
 {name:"después de «Envíalo por correo»",before:["Envíalo por correo"],say:"Evoluciona a Alba Ejemplo de hace tres días a las diez"+work,date:past,time:"10:00"},
 {name:"frase no reconocida: repetir la búsqueda basta",say:"Agenda aparte, Alba Ejemplo"+work,date:past,time:"10:00",repeat:true},
 {name:"corrige la hora",say:"Evoluciona a Alba Ejemplo de hace tres días a las diez"+work,date:past,time:"10:00",newTime:"11:30"},
];
let failed=0;
async function run(profile,userAgent,{name,before=[],say,date,time,repeat,newTime}){
 const page=await browser.newPage({userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});page.setDefaultTimeout(20000);
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.route(/^https?:/i,async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,body=request.postData()?.startsWith("{")?request.postDataJSON():{};
  if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  if(path==="/api/audio-transcription")return route.fulfill({json:{text:""}});
  if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true}});
  if(path==="/api/dictation/structure")return route.fulfill({json:await page.evaluate(text=>window.propose(text),body.transcript)});
  // Como el servidor: solo una búsqueda clínica devuelve la identidad verificada.
  if(path==="/api/live/action"&&body.name==="find_patient")return route.fulfill({json:{foundInApp:true,matchCount:1,needsClarification:false,
   ...(body.args.mobileClinical===true?{mobileIdentified:"name"}:{}),matches:[{id:42,name:"Alba Ejemplo",rut:""}]}});
  return route.fulfill({json:{}});
 });
 try{
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   const graph=()=>{if(window.testMic)return window.testMic;const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain(),mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
    gain.gain.value=0;tone.connect(gain);gain.connect(mic);tone.start();window.testRemote=remote.stream;return window.testMic=mic.stream;};
   document.addEventListener("click",graph,{once:true,capture:true});
   const devices=navigator.mediaDevices||{};
   Object.defineProperty(devices,"getUserMedia",{value:async()=>graph(),configurable:true});Object.defineProperty(navigator,"mediaDevices",{value:devices,configurable:true});
   window.receipts={};
   window.RTCPeerConnection=class extends EventTarget{
    iceGatheringState="complete";addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track}}}}close(){}
    createOffer(){return {sdp:"v=0"}}setLocalDescription(d){this.localDescription=d}
    createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));
     c.send=s=>{const e=JSON.parse(s);if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),30);
      if(e.item?.type==="function_call_output")window.receipts[e.item.call_id]=JSON.parse(e.item.output);};return c;}
    setRemoteDescription(){this.ontrack?.({streams:[testRemote],track:testRemote.getAudioTracks()[0]});mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true;}
   };
  });
  await page.addScriptTag({content:app.text});
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  await page.waitForFunction(()=>window.live);await page.waitForTimeout(400);
  const hear=text=>page.evaluate(transcript=>mock.emit({type:"session.input_transcript.completed",transcript}),text);
  for(const text of before){await hear(text);await page.waitForTimeout(600);}
  await hear(say);await page.waitForTimeout(200);
  let calls=0;
  const call=async(tool,args)=>{
   const id="c"+(++calls);
   await page.evaluate(({id,tool,args})=>{
    mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r"+id}}});
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r"+id,item:{type:"function_call",call_id:id,name:tool,arguments:JSON.stringify(args)}}});
    mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"r"+id}}});
   },{id,tool,args});
   await page.waitForFunction(id=>window.receipts[id],id);
   return page.evaluate(id=>window.receipts[id],id);
  };
  await call("find_patient",{query:"Alba Ejemplo"});
  let opened=await call("open_patient_record",{patientId:42});
  if(repeat){
   assert.equal(opened.blocked,true,"sin identidad verificada la ficha no se abre");
   await call("find_patient",{query:"Alba Ejemplo"});opened=await call("open_patient_record",{patientId:42});
  }
  assert.equal(opened.internalAccess,true,"abre la ficha: "+JSON.stringify(opened).slice(0,200));
  const made=await call("structure_clinical_evolution",{patientId:42,fullName:"Alba Ejemplo",transcript:say,...(date?{clinicalDate:date}:{}),...(time?{clinicalTime:time}:{})});
  assert.equal(made.prepared,true,JSON.stringify(made).slice(0,300));
  let plan=await call("get_clinical_review_plan",{patientId:42,reviewId:made.reviewId});
  if(newTime){
   const amended=await call("amend_clinical_review",{patientId:42,reviewId:made.reviewId,transcript:say,clinicalTime:newTime});
   assert.equal(amended.updated,true,JSON.stringify(amended));
   for(let i=0;i<20;i++){plan=await call("get_clinical_review_plan",{patientId:42,reviewId:made.reviewId});if(plan.ready)break;await page.waitForTimeout(200);}
  }
  const hour=newTime??time;
  assert.equal(plan.ready,true,JSON.stringify(plan).slice(0,300));
  if(date)assert.equal(plan.clinicalDate,date);
  assert.deepEqual(plan.body.match(/Atención realizada a las \d\d:\d\d\./g)??[],hour?[`Atención realizada a las ${hour}.`]:[]);
  if(hour)assert.match(plan.saveOffer.question,new RegExp("a las "+hour));else assert.doesNotMatch(plan.saveOffer.question,/a las/);
  assert.equal(await page.evaluate(()=>window.writes??0),0,"nada se guarda sin el sí");
  assert.deepEqual(errors,[]);
  if(process.env.SHOT&&profile==="Android"&&name.startsWith("hace tres"))console.log(plan.saveOffer.question,"\n"+plan.body);
  console.log("OK",profile,"/",name);
 }catch(error){failed++;console.log("FALLA",profile,"/",name,"/",String(error).slice(0,500),errors.join());}
 finally{await page.close();}
}
try{
 const jobs=profiles.flatMap(([profile,agent])=>cases.map(item=>()=>run(profile,agent,item)));
 await Promise.all([0,1,2].map(async()=>{for(let job;(job=jobs.shift());)await job();}));
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close();}
