// Panel real, señal acústica sintética, GPT-Live y transcriptor simulados. Sin datos ni escrituras reales.
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {readRecording} from "../lib/niza-audio-incident.ts";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {NizaVoiceIncidents} from './components/niza-voice-incidents';
 import {GptLivePanel} from './components/gpt-live-panel';
 import {liveDictationBridge} from './lib/live-dictation-bridge';
 import {createRoot} from 'react-dom/client';
 const plan={found:true,ready:true,reviewId:'fixture',revision:'rev1',patientName:'Ficha Ficticia',clinicalDate:'2026-12-24',title:'Control',body:'Relato de prueba',changes:{},message:'Propuesta'};
 window.savedWrites=0;window.saveAttempts=0;
 liveDictationBridge.register({patientId:101,isOpen:()=>false,
   receipt:()=>window.savedWrites?{reviewId:'fixture',stage:'verified',saved:true,verified:true,evolutionId:1,message:'Verificada'}:null,
   prepare:async()=>({prepared:true,shown:false,saved:false,message:'Propuesta'}),
   plan:()=>({...plan,revision:window.rev??plan.revision,ready:window.savedWrites===0}),
   save:async request=>{
     window.saveAttempts++;
     if(window.readDelay)await new Promise(resolve=>setTimeout(resolve,window.readDelay));
     if(!request.isCurrent()||request.canCommit?.()===false){if(window.readDelay)return {saved:false,blocked:true,reason:request.commitProblem?.()};throw Error('guardia');}
     // Relectura lenta de la ficha con voz nueva de fondo, como en el recorrido real del 26 de diciembre.
     if(window.noiseWhileSaving){
       voiceGain.gain.value=.15;await new Promise(done=>setTimeout(done,600));voiceGain.gain.value=0;
       await new Promise(done=>setTimeout(done,1500));await request.settle?.();
       if(!request.isCurrent()||request.canCommit?.()===false)return {saved:false,blocked:true,reason:'stale_turn'};
     }
     // Como el guardado real: esperar el respaldo pendiente y volver a comprobar.
     await request.settle?.();
     if(!request.isCurrent()||request.canCommit?.()===false)return {saved:false,blocked:true,reason:request.commitProblem?.()};
     if(window.savedWrites)throw Error('duplicado');
     if(request.patientId!==101||request.reviewId!=='fixture'||request.revision!=='rev1')throw Error('destino');
     window.savedWrites++;
     return {saved:true,verified:true,patientId:101};
   }});
 const root=createRoot(document.querySelector('#app'));
 window.showReview=()=>root.render(<NizaVoiceIncidents/>);
 window.showPatient=id=>root.render(<GptLivePanel taskScope={"a".repeat(64)} floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:id}}/>);
 window.showPatient(101);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"]
];
try{
 const cases=process.env.REVIEW_DELAY?[["Sí","paired-delay"],["Sí, no guardes","paired-delay"]]:[
  ...["paired-chat","paired-voice"].flatMap(mode=>["Guarda","No, no guardes","Sí, pero cambia la fecha"].map(answer=>[answer,mode])),
  ["Guarda","direct-closed"],["Guarda","direct-open"],["Sí","direct"],["Sí, guárdala","direct"],["Sí, pero cambia la fecha","direct"],["No, no guardes","direct"],["Sí","direct-revoke"],["Sí","direct-missing"],["Sí","direct-other"],["Sí","recover"],["Sí, no guardes","recover"],["Sí","fast"],["No, no guardes","fast-no"],
  ["Sí","recovered-order"],["Sí","recovered-wrong-permission"],["Sí","recovered-independent"],["No, no guardes","recovered-independent"],
  ["Sí","independent"],["No, no guardes","independent"],
  ["Sí","overlap"],["Sí, guárdala en la ficha nomás","overlap"],["Sí, no guardes","overlap-no"],["Sí","overlap-cut"],["Sí, no guardes","overlap-cut-no"],["Sí, no guardes","overlap-voice-no"],["Sí","overlap-voice"],["Sí","local-no"],["","unanswered"],["Sí","hands-retry"],
  ...["native","switch","conflict","local-new","noise-saving","patient","busy","quota","manual","manual-change","retry",
      "reread","idless","early","split","change","old-delta","late-reread"].map(x=>["Sí",x])
 ];
 for(const [profile,userAgent] of profiles.filter(p=>!process.env.PROFILE||p[0]===process.env.PROFILE))
 for(const [answer,scenario] of cases.filter(p=>!process.env.SCENARIO||process.env.SCENARIO.split(",").includes(p[1]))){
  let uploads=0;
  const review=!!process.env.VOICE_INCIDENTS;
  const fast=scenario==="fast"||scenario==="fast-no";
  const recoveredOrder=scenario==="recovered-order"||scenario==="recovered-independent";
  const independent=scenario==="independent"||scenario==="recovered-independent";
  const saveStages=new Set();
  const waitStage=async(expected)=>{
    const deadline=Date.now()+5000;
    const matches=()=>[expected].flat().some(stage=>saveStages.has(stage));
    while(!matches()&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
    assert.ok(matches(),expected+" / "+JSON.stringify([...saveStages]));
  };
  const chat=scenario==="paired-chat";
  let chatItem,chatResult;
  const scope="a".repeat(64),recordings=[],receipts=new Set();
  let compared=0;
  // El botón de respaldo existe solo en el modo con pantalla: esos casos corren en un navegador de computador.
  const screenMode=scenario==="manual"||scenario==="manual-change";
  const page=await browser.newPage(screenMode?{userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",viewport:{width:1280,height:850}}
    :{userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(process.env.REVIEW_DELAY?42000:22000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  const handle=async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   const args=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/niza/chat/history")return route.fulfill({json:{conversation:{id:"mock",title:"Prueba"},rows:[],next:null}});
   if(path==="/api/niza/chat"){
     if(chatItem){const item=chatItem;chatItem=null;return route.fulfill({json:{output:[item]}});}
     chatResult=JSON.parse(args.input.at(-1).output);
     return route.fulfill({json:{output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Recibo "+seq}]}]}});
   }
   if(path==="/api/live/operations"){
     const rows=request.postDataJSON();
     for(const e of rows){
       receipts.add(e.id+e.result);
       if(e.tool==="save_clinical_review")for(const {stage} of e.points)saveStages.add(e.result+":"+stage);
     }
     return route.fulfill({json:{recorded:true,receipts:rows.map(({id,result})=>({id,result}))}});
   }
   if(path==="/api/live/voice-incidents"){
     const action=new URL(request.url()).searchParams.get("action");
     if(action==="arm")return route.fulfill({json:{scope,until:Date.now()+1800000,grant:"test"}});
     if(action==="store"){
       assert.ok(review);assert.equal(request.headers()["x-niza-grant"],"test");
       const body=request.postDataBuffer(),r=readRecording(body);
       assert.ok(r);assert.ok(receipts.has(r.info.event.id+r.info.event.result));
       recordings.push({body,info:r.info});return route.fulfill({json:{ok:true}});
     }
     if(action==="open")return route.fulfill({body:recordings[0].body,contentType:"application/octet-stream"});
     if(action==="delete"){recordings.pop();return route.fulfill({json:{ok:true}});}
     return route.fulfill({json:{scope,entries:recordings.map(r=>({id:r.info.event.id,at:r.info.event.at}))}});
   }
   if(path==="/api/audio-transcription"){
     if(request.postDataBuffer()?.includes(Buffer.from("niza_comparison"))){
       compared++;return route.fulfill({json:{text:"Sí, guárdala"}});
     }
     if(request.method()==="DELETE")return route.fulfill({json:{cancelled:true}});
     uploads++;
     const body=request.postDataBuffer();
     assert.ok(body.includes(Buffer.from("RIFF"))&&body.includes(Buffer.from("WAVE")),"audio WAV del mismo tramo");
     if(scenario==="busy"&&uploads===1)return route.fulfill({status:429,json:{code:"audio_busy"}});
     if(scenario==="quota")return route.fulfill({status:429,json:{limiteIa:true}});
     if((["switch","patient"].includes(scenario)||scenario.startsWith("overlap")))await new Promise(r=>setTimeout(r,1000));
     return route.fulfill({json:{text:recoveredOrder&&uploads===1?"Revisa la evolución":answer}});
   }
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true,engines:null}});
   if(path==="/api/live/action"&&args.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  };
  // El inspector de WebKit omite adjuntos de FormData y puede alterar los bytes
  // binarios. Recibir WAV y grabaciones en un servidor de prueba de bucle local.
  const server=createServer(async(req,res)=>{
    const parts=[];
    for await(const chunk of req)parts.push(chunk);
    const body=Buffer.concat(parts);
    await handle({request:()=>({method:()=>req.method,url:()=>"http://localhost"+req.url,headers:()=>req.headers,
      postData:()=>body.toString(),postDataBuffer:()=>body,postDataJSON:()=>JSON.parse(body.toString())}),
      fulfill:({json,body,contentType,status=200})=>{res.writeHead(status,{"Content-Type":contentType||"application/json"});res.end(body??JSON.stringify(json));}});
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  server.unref();
  const base="http://127.0.0.1:"+server.address().port;
  await page.route(/^https?:/i,route=>{
    const url=new URL(route.request().url());
    return url.origin===base&&["/api/audio-transcription","/api/live/voice-incidents"].includes(url.pathname)?route.continue():handle(route);
  });
  await page.goto(base+"/");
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
  if(process.env.PANEL_CSS)await page.addStyleTag({content:readFileSync(process.env.PANEL_CSS,"utf8")});
  await page.addScriptTag({content:app.text});
  if(review){
    await page.evaluate(()=>window.showReview());
    await page.locator("summary").first().click();
    await page.getByRole("checkbox").check();
    await page.getByText("Activar para una sesión",{exact:false}).click();
    await page.getByText("Desactivar captura").waitFor();
    await page.evaluate(()=>window.showPatient(101));
  }
  if(chat)await page.getByText("Escribir a Niza",{exact:true}).first().click();
  else await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  try{if(!chat)await page.waitForFunction(()=>window.live);}catch(e){console.log("Startup",await page.locator("body").innerText(),errors);throw e;}
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   if(chat){
     chatItem=item;
     await page.locator('[data-testid="niza-chat"] textarea').fill(text);
     await page.getByTestId("niza-chat-send").click();
     await page.getByText("Recibo "+seq).waitFor().catch(async e=>{console.log((await page.locator("body").innerText()).slice(-420),errors,!!chatItem,!!chatResult);throw e;});
     return chatResult;
   }
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const received=()=>mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    const words=()=>{if(!options.silent)mock.emit({type:"session.input_transcript.delta",delta:options.delay?"Sí":text,event_id:"evt-"+id,start_ms:options.start??(id==="response-1"?150:1700),end_ms:options.end??(id==="response-1"?900:2600)});};
    if(options.segment){
      mock.emit({type:"input_audio_buffer.speech_started",item_id:id});
      mock.emit({type:"session.input_transcript.delta",item_id:id,delta:text,start_ms:options.start,end_ms:options.end});
      if(options.segment==="direct-closed")mock.emit({type:"input_audio_buffer.speech_stopped",item_id:id});
    }else if(options.final)mock.emit({type:"session.input_transcript.done",item_id:id,transcript:text,start_ms:options.start,end_ms:options.end});
    else words();
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    received();
    if(options.delay)setTimeout(()=>mock.emit({type:"session.input_transcript.done",item_id:id,transcript:text,start_ms:options.start,end_ms:options.end}),options.delay);

   },{id,item,text,options});
   await page.waitForFunction(()=>!!window.receipt);
   const result=await page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
   return result;
  };
  try{
   const found=await call("find_patient",{fullName:"Ficha Ficticia"},"Evoluciona a Ficha Ficticia");
   assert.equal(found.matchCount,1,JSON.stringify(found));
   if(scenario.startsWith("paired-")){
     const read=await call("get_clinical_review_plan",{patientId:101,reviewId:"fixture"},"Revisa la evolución",{final:true,start:1700,end:2500});
     assert.ok(read.saveOffer?.confirmationId,JSON.stringify(read));
     if(!chat)await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,start_ms:2600,end_ms:4100}),read.saveOffer.question);
     const readAgain=await call("get_clinical_review_plan",{patientId:101,reviewId:"fixture"},"Léeme la propuesta",{final:true,start:4300,end:4800});
     assert.ok(readAgain.saveOffer?.confirmationId);
     if(!chat)await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,start_ms:4900,end_ms:6000}),readAgain.saveOffer.question);
     const input={patientId:101,reviewId:"fixture",revision:"rev1"};
     if(answer!=="Guarda")input.confirmationId=readAgain.saveOffer.confirmationId;
     const delay=Number(process.env.REVIEW_DELAY||0);
     if(delay)await page.evaluate(ms=>{window.readDelay=ms},delay);
     const result=await call("save_clinical_review",input,answer,{delay,final:!delay,start:6200,end:6800});
     const expected=delay?Number(answer==="Sí"):Number(answer==="Guarda");
     assert.equal(await page.evaluate(()=>window.savedWrites),expected,JSON.stringify(result));
     if(delay){
       await waitStage("running:review_input_partial");
       // El «no» llega durante la relectura y se detiene justo antes de escribir.
       if(!expected)assert.equal(result.reason,"review_declined",JSON.stringify(result));
     }else if(!chat)await waitStage(expected?"verified:review_gate_late":["blocked:review_gate_late","cancelled:review_gate_late"]);
     if(expected){
       assert.ok(result.verified);
       await call("save_clinical_review",input,answer,{final:true,start:7200,end:7800});
     }
     assert.equal(await page.evaluate(()=>window.saveAttempts),delay?1:expected);
     assert.deepEqual(errors,[]);
     console.log("OK",profile,scenario,answer,expected);
     continue;
   }
   await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"Encontrada.",event_id:"o1",start_ms:1100,end_ms:1500}));
   if(recoveredOrder){
     // La recuperación de la orden debe terminar antes de ofrecer el guardado.
     await page.waitForTimeout(450);
     await page.evaluate(()=>{voiceGain.gain.value=.15});
     await page.waitForTimeout(440);
     await page.evaluate(()=>{
       voiceGain.gain.value=0;
       mock.emit({type:"session.input_transcript.delta",delta:"Revisa la evolución",event_id:"review",start_ms:1700,end_ms:2600});
     });
     await page.waitForTimeout(1700);
     assert.equal(uploads,1,"se recuperó la orden antes de la pregunta");
   }else if(review){
     await page.waitForTimeout(450);
     await page.evaluate(()=>{voiceGain.gain.value=.15});await page.waitForTimeout(380);
     await page.evaluate(()=>{voiceGain.gain.value=0});
   }
   const plan=await call("get_clinical_review_plan",{patientId:101,reviewId:"fixture"},"Revisa la evolución",{silent:recoveredOrder});
   assert.ok(plan.saveOffer?.confirmationId,JSON.stringify(plan));
   await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,event_id:"o2",start_ms:2900,end_ms:4700}),plan.saveOffer.question);
   if(review||fast){
     await page.evaluate(()=>{questionGain.gain.value=.15});await page.waitForTimeout(470);
     await page.evaluate(()=>{questionGain.gain.value=0});
   }
   await page.waitForTimeout(fast?170:600);
   const args={patientId:101,reviewId:"fixture",revision:"rev1",confirmationId:plan.saveOffer.confirmationId};
   if(scenario.startsWith("direct")){
     if(["direct-open","direct-closed","direct-missing"].includes(scenario))delete args.confirmationId;
     if(scenario==="direct-other")args.patientId=102;
     const pending=call("save_clinical_review",args,answer,{start:5300,end:5600,segment:scenario==="direct-open"||scenario==="direct-closed"?scenario:null});
     if(scenario==="direct-revoke"){
       await page.waitForTimeout(350);
       await page.evaluate(()=>mock.emit({type:"session.input_transcript.delta",delta:", no guardes",event_id:"stop",start_ms:5610,end_ms:5900}));
     }
     const result=await pending;
     const expected=["direct-closed","direct-open","direct-missing"].includes(scenario)||scenario==="direct"&&["Sí","Sí, guárdala"].includes(answer)?1:0;
     if(!expected)await waitStage(["blocked:review_gate_late","cancelled:review_gate_late"]);
     if(expected){
       assert.equal(result.saved,true,JSON.stringify(result));
       const repeat=await call("save_clinical_review",args,"",{silent:true});
       assert.ok(repeat.alreadySaved&&repeat.verified,JSON.stringify(repeat));
     }
     assert.equal(await page.evaluate(()=>window.savedWrites),expected);
     assert.equal(await page.evaluate(()=>window.saveAttempts),expected);
     assert.equal(uploads,0);
     assert.deepEqual(errors,[]);
     console.log("OK",profile,scenario,answer,expected);
     continue;
   }
   if(["manual","manual-change","retry","hands-retry"].includes(scenario)){
     const miss=await call("save_clinical_review",args,"",{silent:true});
     assert.equal(miss.reason,"transcript_pending",JSON.stringify(miss));
     assert.equal(await page.evaluate(()=>window.savedWrites),0);
     if(scenario==="hands-retry"){
       assert.match(miss.message,/no se oyó la respuesta[\s\S]*¿Guardo/i);
       await page.waitForTimeout(400);
       assert.equal(await page.getByRole("button",{name:"Guardar esta evolución"}).count(),0,"en manos libres no hay nada que tocar");
       // Niza repite la pregunta y el profesional contesta.
       await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,event_id:"again",start_ms:5700,end_ms:6600}),plan.saveOffer.question);
       await page.waitForTimeout(500);
     }else if(scenario!=="retry"){
       // Debe bastar el primer bloqueo para ofrecer confirmación manual.
       const button=page.getByRole("button",{name:"Guardar esta evolución"}).first();
       await button.waitFor({timeout:4000});
       assert.ok(saveStages.has("blocked:capture_missing"),"el Centro debe distinguir el audio ausente");
       await button.evaluate(b=>b.click());
       assert.equal(await page.evaluate(()=>window.savedWrites),0,"un clic programático no es confirmación");
       if(scenario==="manual-change")await page.evaluate(()=>window.rev="rev2");
       await button.scrollIntoViewIfNeeded();
       if(process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE+"/"+profile+"-"+scenario+".png"});
       await button.click({clickCount:2});
       await page.waitForTimeout(350);
       assert.equal(await page.evaluate(()=>window.savedWrites),scenario==="manual"?1:0);
       assert.equal(await page.evaluate(()=>window.saveAttempts),scenario==="manual"?1:0,"sin reenvíos ni cambio de revisión");
       if(scenario==="manual")assert.ok(saveStages.has("verified:confirmation_manual"),"verificación del guardado manual");
       assert.deepEqual(errors,[]);
       console.log("OK perfil",profile,"/ caso",scenario);
       continue;
     }
     await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"¿Confirmas?",event_id:"o3",start_ms:5900,end_ms:6600}));
   }
   const delta=()=>page.evaluate(({scenario,fast})=>mock.emit({type:"session.input_transcript.delta",delta:["split","recovered-order"].includes(scenario)?"S":"Sí",event_id:"d3",
     start_ms:fast?4870:scenario==="old-delta"?450:["retry","hands-retry"].includes(scenario)?7000:5300,end_ms:fast?5320:scenario==="old-delta"?900:["retry","hands-retry"].includes(scenario)?7450:5600,
     ...(fast||["native","conflict"].includes(scenario)?{item_id:"answer"}:{})}),{scenario,fast});
   if(scenario==="early")await delta();
   if(scenario!=="unanswered")await page.evaluate(fast=>{
     if(fast)mock.emit({type:"input_audio_buffer.speech_started",item_id:"answer",audio_start_ms:4870});
     voiceGain.gain.value=.15;
   },fast);
   await page.waitForTimeout(280);
   if(!["early","unanswered"].includes(scenario)&&!independent)await delta();
   await page.waitForTimeout(170);
   await page.evaluate(fast=>{
     voiceGain.gain.value=0;
     if(fast)mock.emit({type:"input_audio_buffer.speech_stopped",item_id:"answer",audio_end_ms:5320});
   },fast);
   if(scenario==="idless")delete args.confirmationId;
   if(["change","reread","late-reread"].includes(scenario)){
     if(scenario==="late-reread")await page.waitForTimeout(1900);
     if(scenario==="change")await page.evaluate(()=>window.rev="rev2");
     const read=await call("get_clinical_review_plan",{patientId:101,reviewId:"fixture"},"",{silent:true});
     assert.equal(read.saveOffer?.confirmationId===args.confirmationId,scenario!=="change");
   }
   if(scenario==="native"){
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Sí",item_id:"answer"}));
     await page.waitForTimeout(1300);
   }
   // Crear la llamada cuando el fragmento ya llegó, o tras la recuperación para probar la confirmación exacta.
   if(scenario==="conflict"){
     await page.waitForTimeout(1800);
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Sí, pero no guardes",item_id:"answer"}));
   }
   if(scenario==="local-new"||scenario==="local-no"){
     await page.waitForTimeout(1800);
     await page.evaluate(()=>{voiceGain.gain.value=.15});
     await page.waitForTimeout(250);
     await page.evaluate(()=>{voiceGain.gain.value=0});
   }
   if(scenario.startsWith("overlap")){
     // Recorrido real del 26 de diciembre, 01:43: la voz de Niza se mezcla con el micrófono cuando la respuesta ya se está transcribiendo.
     const deadline=Date.now()+5000;while(!uploads&&Date.now()<deadline)await page.waitForTimeout(10);
     // «cut»: Niza calla antes que la otra voz. «voice»: solo otra persona. Ambas cortan el respaldo en curso.
     await page.evaluate(both=>{if(both)questionGain.gain.value=.15;voiceGain.gain.value=.15},!scenario.includes("voice"));await page.waitForTimeout(300);
     if(scenario.includes("cut")){await page.evaluate(()=>{questionGain.gain.value=0});await page.waitForTimeout(200);}
     await page.evaluate(()=>{questionGain.gain.value=0;voiceGain.gain.value=0});
   }
   if(scenario==="noise-saving"){
     await page.waitForTimeout(1800);
     await page.evaluate(()=>{window.noiseWhileSaving=true});
   }
   if(scenario==="patient"){
     // Cambiar de ficha durante la petición real al simulador, incluso si WebKit
     // tarda más de 1,3 s en entregar todos los bloques del AudioContext.
     const deadline=Date.now()+5000;
     while(!uploads&&Date.now()<deadline)await page.waitForTimeout(20);
     assert.equal(uploads,1,"la petición debe estar en curso al cambiar de ficha");
     await page.evaluate(()=>window.showPatient(202));
     await page.waitForTimeout(150);
   }
   if(scenario==="recovered-wrong-permission"){
     // El audio se recupera, pero Live devuelve un permiso incorrecto. La validación 2
     // debe identificarlo y jamás llega al puente de escritura.
     const deadline=Date.now()+6000;
     while(!uploads&&Date.now()<deadline)await page.waitForTimeout(20);
     assert.equal(uploads,1,"la respuesta tuvo rescate");
     await page.waitForTimeout(1500);
     args.confirmationId="wrong-fixture-permission";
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
   if(scenario==="local-no"){
     // La negativa entra después de la llamada de Niza, con sus palabras parciales y sin cierre.
     await page.waitForTimeout(300);
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.delta",delta:"No, espera",item_id:"next",event_id:"no",start_ms:9000,end_ms:9400}));
   }
   await page.waitForFunction(()=>!!window.receipt,{},{timeout:25000});
   const result=await page.evaluate(()=>window.receipt);
   const writes=await page.evaluate(()=>window.savedWrites);
   const shouldSave=scenario.startsWith("overlap")&&!scenario.endsWith("no")||answer==="Sí"&&(recoveredOrder||independent||["recover","fast","native","noise-saving","quota","local-new","overlap","busy","retry","hands-retry","reread","late-reread","split","idless","early"].includes(scenario));
   assert.equal(writes,shouldSave?1:0,JSON.stringify({scenario,uploads,result}));
   if(scenario==="recovered-wrong-permission"){
     await waitStage("blocked:review_gate_late");
     await waitStage("blocked:review_confirmation_wrong");
     assert.equal(await page.evaluate(()=>window.saveAttempts),0);
   }
   if(["native","unanswered"].includes(scenario))assert.equal(uploads,0);
   else if(recoveredOrder)assert.equal(uploads,2,"una recuperación de la orden y otra de la respuesta");
   else if(!["change","old-delta","local-new","local-no"].includes(scenario))assert.equal(uploads,scenario==="busy"?2:1,"solo se reintenta un rechazo explícito de reserva");
   if(review){
     await page.waitForTimeout(700);
     if(scenario==="quota"){
       assert.equal(recordings.length,1,await page.locator("body").innerText());
       const {info}=recordings[0];
       assert.equal(info.live,"Sí");assert.match(info.origin,/Revisa/);assert.equal(info.final,false);
       assert.ok(info.sizes.every(n=>n>0));assert.equal(info.event.tool,"save_clinical_review");
       await page.evaluate(()=>window.showReview());
       await page.locator("summary").first().click();await page.getByText("Revisar ·",{exact:false}).click();
       await page.locator('[data-testid="voice-comparison"]').waitFor();
       assert.equal(await page.evaluate(()=>navigator.locks.request("speakdent-niza-voice",{mode:"shared",ifAvailable:true},lock=>!!lock)),false,"voz bloqueada al revisar");
       await page.locator('audio[src][aria-label="Tu respuesta"]').evaluate(async a=>{await a.play();a.pause()});
       await page.getByText("Comparar con otra transcripción").click();
       await page.getByText("Las transcripciones difieren.",{exact:false}).waitFor();
       assert.equal(compared,1);
       assert.equal(await page.evaluate(()=>window.savedWrites),0);
       assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
       if(process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE+"/"+profile+"-voice.png",fullPage:true});
       await page.getByText("Cerrar revisión").click();
       page.once("dialog",d=>d.accept());await page.getByText("Eliminar",{exact:true}).click();
       await page.getByText("Audio y textos eliminados.").waitFor();
       assert.equal(recordings.length,0);
     }else assert.equal(recordings.length,0,scenario+JSON.stringify(recordings.map(r=>r.info.event)));
   }
   if(writes){
     await page.evaluate(({args})=>{
       window.receipt=null;mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"save",item:{type:"function_call",call_id:"again",name:"save_clinical_review",arguments:JSON.stringify(args)}}});
     },{args});
     await page.waitForFunction(()=>!!window.receipt);
     assert.equal(await page.evaluate(()=>window.savedWrites),1);
   }
   assert.deepEqual(errors,[]);
   if(fast||recoveredOrder)assert.equal(await page.evaluate(()=>window.saveAttempts),writes,"sin intentos duplicados o rechazados por el puente");
   console.log("OK perfil",profile,"/ caso",scenario,"/ respuesta simulada",answer,"/ subidas",uploads,"/ guardados",writes);
  }finally{await page.close();server.close()}
 }
}finally{await browser.close()}
