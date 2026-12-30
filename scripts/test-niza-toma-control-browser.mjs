// Panel real en PC; GPT-Live, búsqueda y base simulados. Sin datos ni escrituras reales.
// 29 de diciembre, 9:35 a 9:37, PC: tras un clic, seis llamadas seguidas rechazadas aunque se siguió hablando.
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
 const name='Alba Ejemplo';
 const db=window.db={viewer:{budgetCreationScope:'a'.repeat(64)},patients:[{id:42,name,history:'',allergies:''}],calendarEvents:[],clinicalImages:[],notes:[],budgets:[],payments:[],appointments:[],periodontalExams:{},toothStatuses:{42:emptyOdontogram()}};
 window.saves=[];
 const persist=async action=>{
  window.saves.push(structuredClone(action));
  const chart=db.toothStatuses[42]=structuredClone(db.toothStatuses[42]);
  if(action.action==='addNote'){
   const note={id:500+db.notes.length,patientId:42,title:action.title,body:action.body,requestId:action.requestId,clinicalDate:action.clinicalDate,date:action.clinicalDate,status:'vigente'};
   db.notes=[note,...db.notes];return {ok:true,note};
  }
  if(action.action==='setToothStatus')chart.teeth={...chart.teeth,[action.tooth]:action.status};
  if(action.action==='setCrownDetails')chart.crowns={...chart.crowns,[action.tooth]:{material:action.material,shade:action.shade||'',foundation:action.foundation}};
  if(action.action==='setToothSurface')chart.surfaces={...chart.surfaces,[action.tooth]:{...chart.surfaces?.[action.tooth],[action.surface]:action.finding}};
  return {ok:true,odontogram:chart};
 };
 function App(){
  const [id,setId]=useState(0);const [chart,setChart]=useState(db.toothStatuses[42]);
  return <><GptLivePanel taskScope={'a'.repeat(64)} floating recordsReady
    onNavigate={target=>{if(target.kind==='patient')setTimeout(()=>setId(target.patientId),500);return {shown:true,message:'ok'};}}
    onDocumentPatient={patientId=>({ok:true,patient:{id:patientId,name}})}
    screen={id?{section:'Pacientes',tab:'evoluciones',patient:name,patientId:id}:{section:'Inicio'}}/>
   {id>0&&<ClinicalDictation prominent professionalScope={'a'.repeat(64)} patientId={id} patientName={name} odontogram={chart} latestNote={null} persist={persist} onApplied={data=>setChart(data.toothStatuses[42])}/>}</>;
 }
 createRoot(document.querySelector('#app')).render(<App/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-26T16:00:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
const profiles=[["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]];
// Un clic o una tecla mientras Niza busca la pausan. next: lo que se oye después. opens: si la llamada nueva se cumple.
const cases=[
 {name:"clic y una orden sin verbo de la lista",next:"Evoluciona a la paciente de recién",opens:true},
 {name:"clic y el nombre de la ficha",next:"La ficha de Alba Ejemplo",opens:true},
 {name:"tecla y una orden",key:true,next:"Quiero seguir con Alba Ejemplo",opens:true},
 {name:"clic y «no la abras»",next:"No la abras"},
 {name:"clic y «espera un momento»",next:"Espera un momento"},
 {name:"clic y «gracias»",next:"Gracias, Niza"},
 {name:"clic sin otra orden",next:""},
 {name:"clic, «detente» y una frase cualquiera",halt:true,next:"La ficha de Alba Ejemplo"},
 {name:"clic, «detente» y una orden clara",halt:true,next:"Abre la ficha de Alba Ejemplo",opens:true},
 {name:"botón Detener y una frase cualquiera",stop:true,next:"La ficha de Alba Ejemplo"},
 {name:"botón Detener y una orden clara",stop:true,next:"Abre la ficha de Alba Ejemplo",opens:true},
 {name:"botón Detener y bloquear una fecha",stop:true,next:"Bloquea el viernes",opens:true},
 {name:"botón Detener y «sí, continúa»",stop:true,next:"Sí, continúa",opens:true},
 {name:"botón Detener y un «sí» solo",stop:true,next:"Sí"},
].filter(c=>!process.env.CASE||c.name.includes(process.env.CASE));
let failed=0;
async function run(profile,userAgent,{name,key,stop,halt,next,opens}){
 const page=await browser.newPage({userAgent,viewport:{width:1280,height:850}});page.setDefaultTimeout(20000);
 const errors=[];let uploads=0,searches=0;page.on("pageerror",error=>errors.push(error.message));
 await page.route(/^https?:/i,async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,body=request.postData()?.startsWith("{")?request.postDataJSON():{};
  if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  if(path==="/api/audio-transcription"){if(request.method()!=="DELETE")uploads++;return route.fulfill({json:{text:""}});}
  if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true}});
  if(path==="/api/dictation/structure")return route.fulfill({json:await page.evaluate(text=>window.propose(text),body.transcript)});
  if(path==="/api/clinical"&&await page.evaluate(()=>window.offline))return route.fulfill({status:503,json:{error:"simulado"}});
  if(path==="/api/clinical")return route.fulfill({json:await page.evaluate(()=>window.db)});
  // Como el servidor: solo una búsqueda clínica devuelve la identidad verificada.
  if(path==="/api/live/action"&&body.name==="find_patient"){searches++;await new Promise(done=>setTimeout(done,1500));}
  if(path==="/api/live/action"&&body.name==="list_patient_evolutions")return route.fulfill({json:{patientId:42,evolutions:[]}});
  if(path==="/api/live/action"&&body.name==="find_patient")return route.fulfill({json:{foundInApp:true,matchCount:1,needsClarification:false,
   ...(body.args.mobileClinical===true?{mobileIdentified:"name"}:{}),matches:[{id:42,name:"Alba Ejemplo",rut:""}]}});
  return route.fulfill({json:{}});
 });
 try{
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
   const graph=()=>{if(window.testMic)return window.testMic;const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain(),mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
    window.voiceGain=gain;gain.gain.value=0;tone.connect(gain);gain.connect(mic);tone.start();window.testRemote=remote.stream;return window.testMic=mic.stream;};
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
  const hear=delta=>page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta,event_id:"i"+performance.now(),start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300}),delta);
  await hear("Busca a Alba Ejemplo");await page.waitForTimeout(600);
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
  const finding=call("find_patient",{query:"Alba Ejemplo"});
  for(let i=0;i<60&&!searches;i++)await page.waitForTimeout(25);
  if(stop)await page.getByTestId("niza-stop").click();
  else if(key)await page.keyboard.press("a");
  else await page.mouse.click(640,5);
  await page.getByText("Niza se detuvo").first().waitFor({timeout:3000});
  await finding;await page.waitForTimeout(1700);
  if(halt){await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Detente"}));await page.waitForTimeout(1700);}
  if(next){await hear(next.slice(0,6));await hear(next.slice(6));await page.waitForTimeout(100);}
  const result=await call("open_patient_record",{patientId:42});
  assert.equal(result.blocked!==true&&result.stopped!==true,!!opens,JSON.stringify(result).slice(0,300));
  assert.equal(await page.getByText("Niza se detuvo").count(),opens?0:1,"aviso de pausa");
  assert.deepEqual(errors,[]);
  console.log("OK",profile,"/",name);
 }catch(error){failed++;console.log("FALLA",profile,"/",name,"/",String(error).slice(0,500),errors.join());}
 finally{await page.close();}
}
try{
 const jobs=profiles.flatMap(([profile,agent])=>cases.map(item=>()=>run(profile,agent,item)));
 await Promise.all([0,1,2].map(async()=>{for(let job;(job=jobs.shift());)await job();}));
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close();}
