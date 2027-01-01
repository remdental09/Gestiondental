// Panel real con voz simulada: el odontograma y las demás preguntas por voz se contestan sin esperar el cierre de la transcripción.
// Recorrido real del 26 de diciembre, 02:50: mark_teeth se bloqueó dos veces por confirmation_incomplete. Ninguna ficha ni escritura externa.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady onBudgetAction={window.budgetAction} screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 // La pantalla del odontograma no se monta: la tarea hace la misma pregunta que lib/live-task-agent.ts y cuenta lo que guardaría.
 plugins:[{name:"tarea",setup(b){b.onResolve({filter:/live-task-agent$/},()=>({path:"tarea",namespace:"tarea"}));b.onLoad({filter:/.*/,namespace:"tarea"},()=>({resolveDir:process.cwd(),loader:"ts",contents:`
  import {askVoiceConfirmation} from "./lib/live-voice-confirm.ts";
  export async function runLiveTask(args,approved){
   const remove=!!args.pasos;
   if(!approved)return askVoiceConfirmation("complete_task",args,remove?"Falta «Eliminar» en «Nota ficticia». ¿Lo hago?":"Para Resina compuesta: Pieza 2.5. Caras mesial y oclusal. ¿La guardo?");
   await window.sent();return {done:true,saved:true,verified:true,message:"Prueba ficticia"};
  }`}))}},{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]
];
try{
 const marks=["mark_teeth",{patientId:101,fullName:"Ficha Ficticia",changes:[{tooth:"FDI 1.4",status:"Ausente"}]}];
 const reminder=["delete_reminder",{id:7}];
 const task=["complete_task",{prestacion:"resina compuesta",caras:"mesial y oclusal"}];
 const screen=["complete_task",{pasos:[{accion:"pulsar",en:"Eliminar",contexto:"Nota ficticia"}]}];
 const mail=["prepare_budget_email",{patientId:101,budgetId:57}];
 // partial: las palabras llegan sin cierre. early: se dicen antes de la llamada. during: lo que se oye mientras se relee la ficha.
 const cases=[
  {name:"«sí» sin cierre",tool:marks,answer:"Sí",partial:true,writes:1},
  {name:"«sí» sin cierre antes de la llamada",tool:marks,answer:"Sí",partial:true,early:true,writes:1},
  {name:"«márcala» sin cierre",tool:marks,answer:"Márcala",partial:true,writes:1},
  {name:"otras palabras sin cierre",tool:marks,answer:"Está perfecto, déjala así marcada",partial:true,writes:1},
  {name:"«sí» con cierre",tool:marks,answer:"Sí",writes:1},
  {name:"ruido mientras relee",tool:marks,answer:"Sí",partial:true,during:["ruido"],writes:1},
  {name:"«no» mientras relee",tool:marks,answer:"Sí",partial:true,during:["No, espera"],writes:0},
  {name:"negativa sin cierre",tool:marks,answer:"No la marques",partial:true,writes:0},
  {name:"corrección sin cierre",tool:marks,answer:"Sí, pero es la 15",partial:true,writes:0},
  {name:"silencio y luego «sí»",tool:marks,answer:"",retry:"Sí",writes:1},
  {name:"eliminar: «sí» sin cierre",tool:reminder,answer:"Sí",partial:true,writes:1},
  {name:"eliminar: «elimínalo» sin cierre",tool:reminder,answer:"Elimínalo",partial:true,writes:1},
  {name:"eliminar: «no» sin cierre",tool:reminder,answer:"No, déjalo",partial:true,writes:0},
  {name:"eliminar: otra conversación y luego «sí»",tool:reminder,answer:"Abra la boca",partial:true,retry:"Sí",writes:1},
  {name:"eliminar: «sí» que cambia los datos",tool:reminder,answer:"Sí, cambia el correo",partial:true,writes:0},
  {name:"eliminar: «sí» que cambia los datos, con cierre",tool:reminder,answer:"Sí, cambia el correo",writes:0},
  {name:"eliminar: otra conversación",tool:reminder,answer:"Abra la boca",partial:true,writes:0},
  // Recorrido real del 26 de diciembre, 15:17: complete_task rechazó tres respuestas a «¿La guardo?».
  {name:"prestación: «sí»",tool:task,answer:"Sí",partial:true,writes:1},
  {name:"prestación: «guárdala»",tool:task,answer:"Guárdala",partial:true,writes:1},
  {name:"prestación: «sí, guárdala» antes de la llamada",tool:task,answer:"Sí, guárdala",partial:true,early:true,writes:1},
  {name:"prestación: «guárdala» con cierre",tool:task,answer:"Guárdala",writes:1},
  {name:"prestación: «no la guardes»",tool:task,answer:"No la guardes",partial:true,writes:0},
  {name:"prestación: corrección",tool:task,answer:"Sí, pero es la 26",partial:true,writes:0},
  {name:"secuencia que elimina: «elimínalo»",tool:screen,answer:"Elimínalo",partial:true,writes:1},
  {name:"secuencia que elimina: otra conversación",tool:screen,answer:"Abra la boca",partial:true,writes:0},
  {name:"secuencia que elimina: «guárdala»",tool:screen,answer:"Guárdala",partial:true,writes:0},
  // Recorrido real del 26 de diciembre, 13:08: dos respuestas al envío se rechazaron por no ser un «sí» exacto.
  {name:"correo: «sí, mándalo»",tool:mail,answer:"Sí, mándalo",partial:true,writes:1},
  {name:"correo: «mándaselo» antes de la llamada",tool:mail,answer:"Mándaselo",partial:true,early:true,writes:1},
  {name:"correo: «claro que sí» con cierre",tool:mail,answer:"Claro que sí",writes:1},
  {name:"correo: «no lo mandes»",tool:mail,answer:"No lo mandes",partial:true,writes:0},
  {name:"correo: otro destinatario",tool:mail,answer:"Sí, a mi correo",partial:true,writes:0},
  {name:"correo: correo de otra persona",tool:mail,answer:"Sí, envíalo al correo de Juan",partial:true,writes:0},
  {name:"correo: otra conversación y luego «sí»",tool:mail,answer:"Abra la boca",partial:true,retry:"Sí, envíaselo",writes:1},
  // 29-dic: un «no» o un «pero» junto a la orden repetida vuelve a preguntar. Ni ejecuta ni cancela.
  {name:"insiste, marcar: «no, márcala» y luego «sí»",tool:marks,answer:"No, márcala",partial:true,retry:"Sí",writes:1},
  {name:"insiste, marcar: «sí, pero márcala ahora»",tool:marks,answer:"Sí, pero márcala ahora",partial:true,writes:0},
  {name:"insiste, marcar: «sí, márcala, no hay problema»",tool:marks,answer:"Sí, márcala, no hay problema",partial:true,writes:1},
  {name:"insiste, marcar: «márcala, no»",tool:marks,answer:"Márcala, no",partial:true,writes:0},
  {name:"insiste, prestación: «guárdala, no»",tool:task,answer:"Guárdala, no",partial:true,writes:0},
  {name:"insiste, eliminar: «no, elimínalo» y luego «sí»",tool:reminder,answer:"No, elimínalo",partial:true,retry:"Sí",writes:1},
  {name:"insiste, eliminar: «sí, pero elimínalo ahora»",tool:reminder,answer:"Sí, pero elimínalo ahora",partial:true,writes:0},
  {name:"insiste, eliminar: «sí, elimínalo, no hay problema»",tool:reminder,answer:"Sí, elimínalo, no hay problema",partial:true,writes:1},
  {name:"insiste, prestación: «no, guárdala» y luego «sí»",tool:task,answer:"No, guárdala",partial:true,retry:"Sí",writes:1},
  {name:"insiste, prestación: «sí, pero guárdala ahora»",tool:task,answer:"Sí, pero guárdala ahora",partial:true,writes:0},
  {name:"insiste, prestación: «sí, guárdala, no hay problema»",tool:task,answer:"Sí, guárdala, no hay problema",partial:true,writes:1},
  {name:"insiste, secuencia: «no, elimínalo» y luego «sí»",tool:screen,answer:"No, elimínalo",partial:true,retry:"Sí",writes:1},
  {name:"insiste, secuencia: «sí, pero elimínalo ahora»",tool:screen,answer:"Sí, pero elimínalo ahora",partial:true,writes:0},
  {name:"insiste, secuencia: «sí, elimínalo, no hay problema»",tool:screen,answer:"Sí, elimínalo, no hay problema",partial:true,writes:1},
  {name:"insiste, correo: «no, mándalo» y luego «sí»",tool:mail,answer:"No, mándalo",partial:true,retry:"Sí",writes:1},
  {name:"insiste, correo: «sí, pero mándalo ahora»",tool:mail,answer:"Sí, pero mándalo ahora",partial:true,writes:0},
  {name:"insiste, correo: «sí, mándalo, no hay problema»",tool:mail,answer:"Sí, mándalo, no hay problema",partial:true,writes:1},
 ].filter(c=>!process.env.CASE||c.name.includes(process.env.CASE));
 let failed=0;
 // En tandas: con más de 16 páginas con micrófono a la vez, Chromium deja la siguiente esperando.
 for(const [profile,userAgent] of profiles){
  // La relectura previa de la ficha, donde entran el ruido o el «no», solo ocurre en el celular.
  const list=cases.filter(c=>profile!=="PC"||!c.during);
  for(let from=0;from<list.length;from+=9)await Promise.all(list.slice(from,from+9).map(async({name,tool:[toolName,given],answer,partial=false,early=false,during=[],retry,writes:expected})=>{
  const page=await browser.newPage({userAgent,viewport:{width:390,height:850},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(25000);
  // En el celular la pieza llega ya resuelta por el servidor; en el PC, con su numeración.
  const args=profile==="PC"&&given.changes?{...given,changes:[{tooth:"1.4",numbering:"FDI",status:"Ausente"}]}:given;
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  const chart={teeth:{}};let version=1,writes=0;
  await page.route("**/*",async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   const body=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines:null}});
   if(path==="/api/live/action"&&body.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   if(path==="/api/live/action"&&body.name==="get_dental_chart"){
    // La relectura real de la ficha tarda; ahí entran el ruido o un «no».
    await page.evaluate(()=>{window.saving=true});await new Promise(done=>setTimeout(done,1500));
    return route.fulfill({json:{found:true,patient:{id:101},odontogramUpdatedAt:"v"+version,odontogram:chart}});
   }
   if(path==="/api/live/action"&&body.name==="set_tooth_status"){
    assert.equal(body.args.toothFDI,14);writes++;version++;chart.teeth[14]=body.args.status;
    return route.fulfill({json:{saved:true,verified:true,patientId:101,chartVersion:"v"+version}});
   }
   if(path==="/api/recordatorios"){
    if(body.action==="remove")writes++;
    return route.fulfill({json:{ok:true,reminders:[],recordatorios:[]}});
   }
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
  await page.exposeFunction("sent",()=>{writes++;});
  await page.evaluate(()=>{window.budgetAction=async(name,args,_signal,approved)=>{
   if(name==="prepare_budget_email")return {ok:true,prepared:true,sent:false,...args,reviewId:"revision",to:"ficha.prueba@ejemplo.com"};
   if(name!=="send_budget_email")return {ok:true};
   if(!approved)return {sent:false,question:"¿Envío el presupuesto número 57 al correo ficha punto prueba arroba ejemplo punto com?"};
   await window.sent();return {ok:true,sent:true,receiptVerified:true,budgetId:57,patientId:101};
  }});
  await page.addScriptTag({content:app.text});
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  await page.waitForFunction(()=>window.live);
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const words=()=>{if(!text)return;mock.emit({type:"session.input_transcript.delta",delta:text,item_id:"said-"+id});if(!options.partial)mock.emit({type:"session.input_transcript.done",transcript:text,item_id:"said-"+id});};
    if(!options.late)words();
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    if(options.late)setTimeout(words,200);
   },{id,item,text,options});
   if(options.during?.length){
    await page.waitForFunction(()=>window.saving);
    await page.evaluate(words=>{for(const [index,text] of words.entries()){
     const item_id="nuevo"+index;
     mock.emit({type:"input_audio_buffer.speech_started",item_id});
     if(text!=="ruido")mock.emit({type:"session.input_transcript.delta",item_id,delta:text});
    }},options.during);
   }
   await page.waitForFunction(()=>!!window.receipt);
   return page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
  };
  try{
   const found=await call("find_patient",{fullName:"Ficha Ficticia"},"Evoluciona a Ficha Ficticia");
   assert.equal(found.matchCount,1,JSON.stringify(found));
   const offer=await call(toolName,args,"Haz el cambio ficticio");
   assert.ok(offer.confirmationId&&offer.question,JSON.stringify(offer));
   assert.equal(writes,0,"preguntar no escribe");
   await page.evaluate(delta=>{window.saving=false;mock.emit({type:"session.output_transcript.delta",delta})},offer.question);
   if(offer.action)toolName=offer.action;
   const confirmed={...(offer.arguments??args),confirmationId:offer.confirmationId};
   let result=await call(toolName,confirmed,answer,{partial,late:!early,during});
   if(retry){
    assert.equal(writes,0);assert.ok(String(result.message).includes(offer.question),"vuelve a preguntar por voz: "+JSON.stringify(result));
    result=await call(toolName,confirmed,retry,{partial:true,late:true});
   }
   assert.deepEqual(errors,[]);
   const ok=writes===expected;if(!ok)failed++;
   console.log(ok?"OK":"FALLA",profile,"/",name,"/ escrituras simuladas",writes,ok?"":JSON.stringify(result).slice(0,400));
  }catch(error){failed++;console.log("FALLA",profile,"/",name,"/",String(error).slice(0,300));
  }finally{await page.close()}
 }));}
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close()}
