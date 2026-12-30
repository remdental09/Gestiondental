// Panel y revisor reales en PC, Android e iPhone; GPT-Live, búsqueda, motor y base simulados. Sin datos ni escrituras reales.
// Prueba de Luis del 27 de diciembre, 11:24: «No, con odontograma» frenaba el guardado y la marca quedaba aislada de la evolución.
// Ahora son dos pasos: primero se guarda el texto y después se pregunta, aparte, por el odontograma.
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
    onNavigate={target=>{if(target.kind==='patient')setTimeout(()=>setId(target.patientId),20);return {shown:true,message:'ok'};}}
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
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
const crown="Evoluciona a Alba Ejemplo, se cementa corona de zirconio en la pieza 1.6. Control en una semana.";
const cases=[
 {name:"dos preguntas y las marcas ligadas",say:crown,first:"Sí",second:"Sí",marks:true},
 {name:"«No, con odontograma» guarda y pregunta después",say:crown,first:"No, con odontograma",second:"Sí",marks:true},
 {name:"repite la marca sin decir a qué responde",say:crown,first:"Sí",second:"Sí",marks:true,loose:true},
 {name:"falla la lectura: vuelve a ofrecer las mismas piezas",say:crown,first:"Sí",second:"Sí",marks:true,flaky:true},
 {name:"«Entonces solo como texto» no pregunta por el odontograma",say:crown,first:"Entonces solo como texto"},
 {name:"«No» al odontograma deja solo la evolución",say:crown,first:"Sí",second:"No"},
 {name:"«No» a la evolución no guarda nada",say:crown,first:"No",nothing:true},
 {name:"sin piezas no hay segunda pregunta",say:"Evoluciona a Alba Ejemplo, se realiza control y se indica higiene oral.",first:"Sí",plain:true},
];
// Orden de herramientas de las 08:22 (iPhone, manos libres). Relato y respuestas de laboratorio.
const recoveryCases=["normal","literal","negativa","sinRespuesta","rechazo","nomenclatura","otraFicha","repetida"].map(route=>({
 name:"08:22 · "+route,route,plain:true,say:"Evoluciona a Alba Ejemplo, se realiza control y se indica higiene oral.",first:route==="negativa"?"No":"Sí",nothing:route==="negativa"
}));
let failed=0;
async function run(profile,userAgent,{name,say,first,second,marks,loose,nothing,plain,flaky,route:scenario}){
 const phone=profile!=="PC";
 const page=await browser.newPage({userAgent,viewport:phone?{width:390,height:850}:{width:1280,height:850},isMobile:phone,hasTouch:phone});page.setDefaultTimeout(20000);
 const requests=[];const errors=[],reads=[];page.on("pageerror",error=>errors.push(error.message));
 await page.route(/^https?:/i,async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,body=request.postData()?.startsWith("{")?request.postDataJSON():{};
  if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
  if(path==="/api/audio-transcription")return route.fulfill({json:{text:""}});
  if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true}});
  if(path==="/api/dictation/structure"){
   requests.push(body.transcript);
   if(scenario==="sinRespuesta"&&requests.length===1)return route.abort("internetdisconnected");
   if(scenario==="rechazo")return route.fulfill({status:403,json:{error:"Acceso de prueba denegado"}});
   if(scenario==="nomenclatura")return route.fulfill({status:503,json:{error:"No se pudo leer la nomenclatura"}});
   if(scenario==="literal"||scenario==="negativa")return route.fulfill({json:{
    ...await page.evaluate(text=>window.propose(text),body.transcript),engine:"reglas-locales",model:null,aiError:"Falló la corrección de prueba"
   }});
   return route.fulfill({json:await page.evaluate(text=>window.propose(text),body.transcript)});
  }
  if(path==="/api/clinical"&&await page.evaluate(()=>window.offline))return route.fulfill({status:503,json:{error:"simulado"}});
  // Como el servidor: con ?paciente responde solo esa ficha.
  if(path==="/api/clinical"){const only=new URL(request.url()).searchParams.get("paciente");reads.push(only);
   return route.fulfill({json:{...await page.evaluate(()=>window.db),...(only?{onlyPatient:Number(only)}:{})}});}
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
  if(scenario)await page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta}),say.slice(0,30));
  else await hear(say);
  await page.waitForTimeout(200);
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
  const opened=await call("open_patient_record",{patientId:42});
  // En el PC el panel comprueba el destino en la aplicación completa, que aquí no está: basta la ficha en pantalla.
  assert.ok(opened.internalAccess||opened.state?.patient==="Alba Ejemplo","abre la ficha: "+JSON.stringify(opened).slice(0,200));
  if(!phone)await page.waitForTimeout(400);
  const legacy={patientId:scenario==="otraFicha"?43:42,fullName:"Alba Ejemplo",body:say,confirmed:true};
  const made=scenario?await call("append_clinical_evolution",legacy):await call("structure_clinical_evolution",{patientId:42,fullName:"Alba Ejemplo",transcript:say});
  if(scenario){
   assert.deepEqual(await page.evaluate(()=>window.saves),[]);
   assert.deepEqual(requests,scenario==="otraFicha"?[]:[say],JSON.stringify(made).slice(0,210));
   if(["otraFicha","sinRespuesta","rechazo","nomenclatura"].includes(scenario)){
    assert.notEqual(made.prepared,true);assert.notEqual(made.motorFailed,true);assert.ok(!made.saveOffer);
    if(scenario!=="otraFicha"){
     const pending=await call("get_clinical_review_plan",{patientId:42,reviewId:made.reviewId});
     assert.equal(pending.transcript,say);assert.notEqual(pending.ready,true);
     const status=await call("get_clinical_review_status",{patientId:42,reviewId:made.reviewId});
     assert.equal(status.prepared,false);assert.equal(status.transcriptPreserved,true);
     if(scenario==="sinRespuesta"){
      const retry=await call("amend_clinical_review",{patientId:42,reviewId:made.reviewId,transcript:pending.transcript});
      assert.equal(retry.updated,true,JSON.stringify(retry).slice(0,200));
      // El reintento es asíncrono. Como GPT-Live, solo releer el plan si la corrección sigue trabajando.
      const readPlan=()=>call("get_clinical_review_plan",{patientId:42,reviewId:made.reviewId});
      let recovered=await readPlan();
      for(let i=0;i<12&&recovered.inProgress;i++){await page.waitForTimeout(150);recovered=await readPlan();}
      assert.ok(recovered.ready&&recovered.reviewId===made.reviewId&&recovered.saveOffer,JSON.stringify(recovered).slice(0,240));
      assert.deepEqual(requests,[say,say]);assert.deepEqual(await page.evaluate(()=>window.saves),[]);
     }
    }
    assert.deepEqual(errors,[]);console.log("OK",profile,name);return;
   }
   if(scenario==="repetida"){
    const twice=await call("append_clinical_evolution",legacy);
    assert.notEqual(twice.saved,true);assert.equal(requests.length,1);
   }
  }
  assert.equal(made.prepared,true,JSON.stringify(made).slice(0,300));
  const plan=await call("get_clinical_review_plan",{patientId:42,reviewId:made.reviewId});
  assert.equal(plan.ready,true,JSON.stringify(plan).slice(0,300));
  if(scenario==="literal"||scenario==="negativa"){
   assert.ok(made.motorFailed&&plan.noteOnly);assert.equal(plan.transcript,say);
   assert.match(plan.saveOffer.question,/literal/i);
  }else assert.match(plan.saveOffer.question,/¿Guardo la evolución de Alba Ejemplo\?$/);
  assert.equal(/^Primero guardo el texto/.test(plan.saveOffer.question),!plain,plan.saveOffer.question);
  // Como GPT-Live 1.2: Niza dice la pregunta y la respuesta llega por trozos, sin aviso de «frase terminada».
  const answer=async(question,text)=>{
   for(const [type,delta] of [["output",question],["input",text]]){
    await page.evaluate(({type,delta})=>mock.emit({type:`session.${type}_transcript.delta`,delta,event_id:type+performance.now(),start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300}),{type,delta});
    await page.waitForTimeout(500);
   }
   await page.waitForTimeout(400);
  };
  const saves=()=>page.evaluate(()=>window.saves);
  await answer(plan.saveOffer.question,first);
  const saved=await call("save_clinical_review",{patientId:42,reviewId:made.reviewId,revision:plan.revision,confirmationId:plan.saveOffer.confirmationId});
  if(nothing){
   assert.notEqual(saved.saved,true);assert.deepEqual(await saves(),[]);
  }else{
   assert.equal(saved.verified,true,JSON.stringify(saved).slice(0,500));
   assert.deepEqual((await saves()).map(item=>item.action),["addNote"],"el primer paso solo guarda el texto");
   if(scenario==="literal")assert.equal((await saves())[0].body,say);
   if(!second)assert.equal(saved.nextQuestion,undefined,saved.nextQuestion);
   else{
    assert.match(saved.nextQuestion,/^¿Marco en el odontograma: .*corona de zirconio\?$/);
    await answer(saved.nextQuestion,second);
    let mark;
    if(flaky){
     await page.evaluate(()=>{window.offline=true;});
     mark=await call("mark_teeth",{...saved.arguments,confirmationId:saved.confirmationId});
     await page.evaluate(()=>{window.offline=false;});
     assert.notEqual(mark.saved,true);assert.equal(mark.nextQuestion,saved.nextQuestion);assert.notEqual(mark.confirmationId,saved.confirmationId);
     assert.equal((await saves()).length,1,"la lectura fallida no escribe");
     await answer(mark.nextQuestion,second);
     mark=await call("mark_teeth",{...mark.arguments,confirmationId:mark.confirmationId});
    }else mark=await call("mark_teeth",loose?{patientId:42,fullName:"Alba Ejemplo",changes:[{tooth:"16",numbering:"fdi",status:"Corona"}]}:{...saved.arguments,confirmationId:saved.confirmationId});
    const written=(await saves()).slice(1);
    if(marks){
     assert.equal(mark.verified,true,JSON.stringify(mark).slice(0,500));
     assert.deepEqual(written.map(item=>item.action),["setToothStatus","setCrownDetails"]);
     assert.ok(written.every(item=>item.sourceEvolutionId===500&&item.tooth===16),"quedan ligadas a la evolución");
    }else{assert.notEqual(mark.saved,true);assert.deepEqual(written,[]);}
   }
   assert.equal((await saves()).filter(item=>item.action==="addNote").length,1,"una sola evolución");
  }
  assert.ok(reads.every(only=>only==="42"),"guardar por voz relee solo la ficha: "+reads.join());
  if(!nothing)assert.ok(reads.length>=2,"lee antes y después de guardar");
  assert.deepEqual(errors,[]);
  console.log("OK",profile,"/",name);
 }catch(error){failed++;console.log("FALLA",profile,"/",name,"/",String(error).slice(0,500),errors.join());}
 finally{await page.close();}
}
try{
 const chosen=process.argv.includes("--route-only")?recoveryCases:[...cases,...recoveryCases];
 const jobs=profiles.flatMap(([profile,agent])=>chosen.map(item=>()=>run(profile,agent,item)));
 await Promise.all([0,1,2,3].map(async()=>{for(let job;(job=jobs.shift());)await job();}));
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close();}
