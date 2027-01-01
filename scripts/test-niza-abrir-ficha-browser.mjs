// Panel y revisor reales en Android e iPhone; GPT-Live, búsqueda, respaldo de audio y base simulados. Sin datos ni escrituras reales.
// Prueba de Luis en el iPhone, 27 de diciembre, 18:44: la ficha se buscó bien y aun así se bloqueó tres veces al abrirla.
// 1) Se oyó otro trozo de la orden mientras se cargaba el motor y la búsqueda ya hecha se descartó.
// 2) Al abrir la ficha, su propio cambio de pantalla anuló la orden que el respaldo de audio había completado.
// La comprobación del paciente se mantiene: otra ficha, un identificador ausente o una corrección siguen frenando.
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
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
// during: lo que se oye mientras se busca. moving: lo que se oye mientras la ficha se abre. args: lo que pide Niza al abrir.
const cases=[
 {name:"motor y búsqueda con la orden que sigue",engine:true,during:" y evoluciona la pieza 22",opens:true},
 {name:"búsqueda sola con la orden que sigue",during:" y evoluciona la pieza 22",opens:true},
 {name:"consulta directa con la orden que sigue",engine:true,during:" y evoluciona la pieza 22",tool:"list_patient_evolutions",opens:true},
 {name:"la orden que sigue no autoriza otra ficha",engine:true,during:" y evoluciona la pieza 22",args:{patientId:43}},
 {name:"la orden que sigue exige el identificador",engine:true,during:" y evoluciona la pieza 22",args:{}},
 {name:"«No, espera» descarta la búsqueda",engine:true,during:" No, espera"},
 {name:"una corrección descarta la búsqueda",engine:true,during:" perdón, es otra paciente"},
 {name:"«la de Juana» descarta la búsqueda",engine:true,during:" digo, Juana Ejemplo"},
 {name:"sin interrupciones",engine:true,opens:true},
 {name:"sin interrupciones y otra ficha",engine:true,args:{patientId:43}},
 {name:"orden completada por el respaldo de audio",backup:true,opens:true},
 {name:"voz nueva mientras se abre",moving:" y evoluciona la pieza 22",opens:true},
 {name:"«No, espera» mientras se abre",moving:" No, espera"},
 {name:"«por favor no abras esa ficha» mientras se abre",moving:" por favor no abras esa ficha"},
 {name:"«por favor no abras esa ficha» mientras se busca",engine:true,during:" por favor no abras esa ficha"},
].filter(c=>!process.env.CASE||c.name.includes(process.env.CASE));
let failed=0;
async function run(profile,userAgent,{name,engine,during,moving,backup,args={patientId:42},tool="open_patient_record",opens}){
 const say=backup?"Abre la ficha de Alba Ejemplo y marca la 16 con corona":"Abre la ficha de Alba Ejemplo";
 const page=await browser.newPage({userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});page.setDefaultTimeout(20000);
 const errors=[];let uploads=0,searches=0;page.on("pageerror",error=>errors.push(error.message));
 await page.route(/^https?:/i,async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,body=request.postData()?.startsWith("{")?request.postDataJSON():{};
  if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  if(path==="/api/audio-transcription"){if(request.method()!=="DELETE")uploads++;return route.fulfill({json:{text:backup?say:""}});}
  if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true}});
  if(path==="/api/dictation/structure")return route.fulfill({json:await page.evaluate(text=>window.propose(text),body.transcript)});
  if(path==="/api/clinical"&&await page.evaluate(()=>window.offline))return route.fulfill({status:503,json:{error:"simulado"}});
  if(path==="/api/clinical")return route.fulfill({json:await page.evaluate(()=>window.db)});
  // Como el servidor: solo una búsqueda clínica devuelve la identidad verificada.
  if(path==="/api/live/action"&&body.name==="find_patient"){searches++;await new Promise(done=>setTimeout(done,700));}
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
  if(backup){await page.waitForTimeout(500);await page.evaluate(()=>{voiceGain.gain.value=.15;});}
  await page.waitForTimeout(backup?400:0);await hear(backup?"Abre la ficha de Alba":say);await page.waitForTimeout(backup?150:600);
  if(backup){await page.evaluate(()=>{voiceGain.gain.value=0;});for(let i=0;i<80&&!uploads;i++)await page.waitForTimeout(50);assert.ok(uploads,"el respaldo no se pidió");await page.waitForTimeout(300);}
  // Niza empieza a responder: lo que se oiga después es un trozo nuevo, como en el recorrido real.
  if(during||moving){await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"La busco",event_id:"o1"}));await page.waitForTimeout(100);}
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
  const finding=engine?call("select_engine",{engine:"clinico",patient:"Alba Ejemplo"}):call("find_patient",{query:"Alba Ejemplo"});
  if(during){for(let i=0;i<60&&!searches;i++)await page.waitForTimeout(25);await page.waitForTimeout(150);await hear(during);}
  await finding;assert.equal(searches,1);
  const opening=call(tool,args);
  if(moving){await page.waitForTimeout(150);await hear(moving);}
  const result=await opening,ok=tool==="open_patient_record"?result.internalAccess===true:result.blocked!==true&&!result.error;
  assert.equal(ok,!!opens,JSON.stringify(result).slice(0,300));
  if(opens&&tool==="open_patient_record"){
   // Lo que sigue trabaja sobre esa ficha sin volver a buscarla; otra ficha sigue frenada.
   const next=await call("list_patient_evolutions",{patientId:42});
   assert.notEqual(next.blocked,true,"siguiente paso: "+JSON.stringify(next).slice(0,300));
   if(backup){
    // El resto de la misma orden sigue en pie después de abrir: no pide «la frase completa» otra vez.
    const mark=await call("mark_teeth",{patientId:42,fullName:"Alba Ejemplo",changes:[{tooth:"16",numbering:"fdi",status:"Corona"}]});
    assert.ok(!["transcript_pending","confirmation_changed"].includes(mark.reason),"la orden se perdió: "+JSON.stringify(mark).slice(0,300));
   }
   assert.equal((await call("list_patient_evolutions",{patientId:43})).blocked,true,"otra ficha");
  }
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
