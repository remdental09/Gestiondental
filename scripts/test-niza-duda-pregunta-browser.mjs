// Regla general (29-dic-2026, Luis: «que los bloqueos no sigan»), en el panel real con servidor simulado.
// 1) Recorre TODAS las funciones del catálogo con una frase que SpeakDent no reconoce: ninguna puede bloquear por la forma de decirlo.
// 2) Comprueba la pregunta que la reemplaza: «sí» hace exactamente lo preguntado; «no», otra fecha o el silencio no hacen nada.
// 3) Repite el catálogo con otra frase oída justo después de la orden: tampoco puede rechazarla.
// PART=catalogo|despues|dialogos, PROFILE=iPhone|Android|PC, ONLY=función,función
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {addTariffReplyChecks} from "./check-niza-tariff-reply.mjs";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const NEUTRAL="Hágale nomás con eso";
const cat=await build({stdin:{contents:"export {clinicalFunctions} from './lib/live-clinical.ts';export {executionPolicy} from './lib/niza-execution.ts'",resolveDir:process.cwd(),loader:"ts"},alias:{"@":process.cwd()},bundle:true,platform:"node",format:"esm",write:false,logLevel:"error",
 plugins:[{name:"x",setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:"env",namespace:"t"}));b.onLoad({filter:/.*/,namespace:"t"},()=>({contents:"export const env = {}"}));}}]});
const m=await import("data:text/javascript;base64,"+Buffer.from(cat.outputFiles[0].contents).toString("base64"));
const val=(k,s)=>{ if(!s)return "x"; if(s.enum)return s.enum.find(v=>v!=null&&v!==""); if(s.anyOf||s.oneOf)return val(k,(s.anyOf??s.oneOf)[0]);
 const t=Array.isArray(s.type)?s.type[0]:s.type;
 if(k==="patientId")return 101; if(/time|start$|hour/i.test(k)&&t==="string")return "10:00"; if(k==="end")return "11:00"; if(/day|date|until|from|^to$/i.test(k)&&t==="string")return "2099-07-07";
 if(k==="toothFDI"||k==="tooth")return t==="string"?"16":16; if(/phone/i.test(k))return "+56911112222"; if(/mail|^to$/i.test(k)&&t==="string")return "prueba@example.com"; if(/revision|token|Id$/i.test(k)&&t==="string")return "r1";
 if(/fullName|name/i.test(k)&&t==="string")return "Ficha Ficticia";
 if(t==="integer"||t==="number")return Math.max(s.minimum??1,1); if(t==="boolean")return true; if(t==="array")return [val(k,s.items)]; if(t==="object"){const o={};for(const q of s.required??Object.keys(s.properties??{}).slice(0,2))o[q]=val(q,s.properties?.[q]);return o;} return "Texto de prueba";};
const tools=(await m.clinicalFunctions("fixture",{vademecum:true})).map(f=>({name:f.name,args:val("",{...f.parameters,type:"object"}),props:Object.keys(f.parameters.properties??{})})).map(t=>{if(t.props.includes("patientId"))t.args.patientId=101;t.kind=m.executionPolicy(t.name,t.args).kind;return t;}).filter(t=>!["stop_ui_actions","select_engine"].includes(t.name));
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)} floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-29T23:37:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"t",namespace:"w"}));b.onLoad({filter:/.*/,namespace:"w"},()=>({contents:'export default ""'}))}}]});
const uas={Android:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",iPhone:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",PC:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"};

const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
const day="2099-07-07",block={id:1,day,start:"10:00",end:"11:00",reason:"Texto de prueba",repeat:"none",boxName:"Box A",revision:"r1"};
/** Una conversación: cada paso es lo que dice el profesional y la llamada que hace Niza, con acceso a la respuesta anterior. */
const talk=async(mode,profile,steps,tariff)=>{
 const mobile=profile!=="PC",page=await browser.newPage({userAgent:uas[profile],viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile});page.setDefaultTimeout(15000);
 const results=[],posts=[],plans=[],errors=[];let receipt=null;page.on("pageerror",e=>errors.push(e.message));
 try{
 await page.route("**/*",async route=>{const r=route.request(),p=new URL(r.url()).pathname,b=r.postData()?.startsWith("{")?r.postDataJSON():{};
  if(p==="/")return route.fulfill({contentType:"text/html",body:'<div id="app"></div>'});
  if(tariff&&p==="/api/aranceles/custom")return route.fulfill(tariff(r.method(),b));
  if(p==="/api/live/session")return route.fulfill({json:{sessionId:"f",sdp:"v=0",startupSeeded:true,engines:null}});
  if(p==="/api/niza/chat/history"){const c={id:"mock",title:"x",created_at:"2026-12-30T01:00:00Z",updated_at:"2026-12-30T01:00:00Z"};return route.fulfill({json:r.method()==="POST"?{ok:true,conversation:c}:new URL(r.url()).searchParams.get("id")?{conversation:c,rows:[],next:null}:{rows:[c],next:null}});}
  if(p==="/api/niza/chat"){const l=b.input.at(-1);if(l.type==="function_call_output")receipt=JSON.parse(l.output);const n=plans.shift();
   return route.fulfill({json:{output:n?.name?[{type:"function_call",call_id:"c"+Math.random(),name:n.name,arguments:JSON.stringify(n.args)}]:[{type:"message",role:"assistant",content:[{type:"output_text",text:n?.say??"Recibido"}]}]}});}
  if(p==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
  if(p==="/api/live/action"&&b.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
  if(p==="/api/live/action"&&b.name==="list_agenda_blocks")return route.fulfill({json:{total:1,blocks:[block]}});
  if(p==="/api/live/action"&&b.name==="remove_agenda_block"){posts.push({name:b.name,args:b.args});return route.fulfill({json:{removed:true,saved:true,verified:true,blockId:b.args.blockId}});}
  if(p==="/api/live/action"&&["create_agenda_block","create_appointment","move_app_appointment"].includes(b.name)){posts.push({name:b.name,args:b.args});return route.fulfill({json:{saved:true,created:true,verified:true,block:{id:2,day}}});}
  if(p==="/api/appointment-mail"){
   if(r.method()==="POST"){posts.push({name:"mail",args:b});return route.fulfill({json:{delivery:"gmail_accepted"}});}
   return route.fulfill({json:{preview:{eventId:-1,patientId:101,startAt:"2099-07-07T14:00:00Z",patientName:"Ficha Ficticia",email:"prueba@example.com",from:"clinica@example.com",day:"martes 7 de julio",time:"10:00",previousSentAt:null}}});}
  return route.fulfill({json:{saved:true,verified:true,done:true,patientId:101}});});
 await page.goto("http://localhost/");
 await page.evaluate(()=>{const mk=()=>{if(window.testMic)return testMic;const c=new AudioContext(),m=c.createMediaStreamDestination(),r=c.createMediaStreamDestination();window.testRemote=r.stream;window.testMic=m.stream;return m.stream;};document.addEventListener("click",mk,{once:true,capture:true});
  const d=navigator.mediaDevices??{};Object.defineProperty(d,"getUserMedia",{value:async()=>mk(),configurable:true});Object.defineProperty(navigator,"mediaDevices",{value:d,configurable:true});
  window.RTCPeerConnection=class extends EventTarget{iceGatheringState="complete";addTransceiver(){return{sender:{track:null,async replaceTrack(t){this.track=t}}}}close(){}createOffer(){return{sdp:"v=0"}}setLocalDescription(x){this.localDescription=x}
  createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));c.send=s=>{const e=JSON.parse(s);if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),50);if(e.item?.type==="function_call_output")window.receipt=JSON.parse(e.item.output);};return c}
  setRemoteDescription(){this.ontrack?.({streams:[testRemote],track:testRemote.getAudioTracks()[0]});mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true}}});
 await page.addScriptTag({content:app.text});
 if(mode==="chat")await page.getByText("Escribir a Niza",{exact:true}).first().click();
 else{await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();await page.waitForFunction(()=>window.live);}
 for(let n=1;n<=steps.length;n++){
  const step=steps[n-1];if(step.skip?.(results.at(-1)))continue;
  const call={name:step.name,args:typeof step.args==="function"?step.args(results.at(-1)):step.args};
  if(mode==="chat"){
   const say="Recibido "+n;receipt=null;plans.push(call,{say});
   await page.locator('[data-testid="niza-chat"] textarea').fill(step.text);await page.getByTestId("niza-chat-send").click();
   await page.getByTestId("niza-chat-history").getByText(say).waitFor();results.push(receipt);
  }else{
   await page.evaluate(({t,text,n})=>{window.receipt=null;mock.emit({type:"input_audio_buffer.speech_started",item_id:"s"+n});
    const transcript=()=>{mock.emit({type:"session.input_transcript.delta",delta:text,item_id:"s"+n});if(!t.open)mock.emit({type:"session.input_transcript.done",transcript:text,item_id:"s"+n});};
    if(t.deferTranscript)setTimeout(transcript,80);else transcript();
    mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r"+n}}});mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r"+n,item:{type:"function_call",name:t.name,arguments:JSON.stringify(t.args),call_id:"c"+n}}});
    // Lo que se oye justo después de que Niza llamó.
    if(t.late)setTimeout(()=>{mock.emit({type:"input_audio_buffer.speech_started",item_id:"l"+n});mock.emit({type:"session.input_transcript.delta",delta:t.late,item_id:"l"+n});mock.emit({type:"session.input_transcript.done",transcript:t.late,item_id:"l"+n});},20);},{t:{...call,late:step.late,open:step.open,deferTranscript:step.deferTranscript},text:step.text,n});
   await page.waitForFunction(()=>!!window.receipt);results.push(await page.evaluate(()=>window.receipt));
   await page.evaluate(n=>mock.emit({type:"response.event",event:{type:"response.done",response:{id:"r"+n}}}),n);
  }
 }
 return {results,posts,errors};
 }finally{await page.close().catch(()=>{});}
};
let failures=0,done=0;
const check=async(label,run)=>{try{await run();done++;console.log("OK",label);}catch(e){failures++;console.log("FALLA",label,String(e.message).slice(0,700));}};
const pool=async(jobs,size=5)=>{let i=0;await Promise.all(Array.from({length:size},async()=>{while(i<jobs.length)await jobs[i++]();}));};
const part=process.env.PART,only=process.env.ONLY?.split(","),want=p=>!process.env.PROFILE||p===process.env.PROFILE;
const jobs=[];
// Lo que se detiene por el estado y no por la frase: falta la ficha comprobada, el documento abierto o la evolución propuesta.
// Se detiene igual con una orden clara. No agregar aquí una función para tapar un bloqueo por palabras.
const byState=/^(?:Verifica la ficha con find_patient|Identifica la ficha con find_patient|Los documentos no están disponibles|No se pudo abrir la ficha|La respuesta no autoriza guardar|Comprueba el estado de esta revisión)/;
if(!part||part==="catalogo")for(const [mode,profile] of [["voz","iPhone"],["voz","Android"],["chat","PC"]].filter(x=>want(x[1])))for(const t of tools.filter(t=>!only||only.includes(t.name)))
 jobs.push(()=>check(`catálogo ${mode} ${profile} ${t.name}`,async()=>{
  const first=mode==="voz"&&(t.props.includes("patientId")||t.kind!=="read")?[{text:"Busca a Ficha Ficticia",name:"find_patient",args:{fullName:"Ficha Ficticia"}}]:[];
  const {results}=await talk(mode,profile,[...first,{text:NEUTRAL,name:t.name,args:t.args}]),r=results.at(-1);
  assert.ok(!r?.blocked||byState.test(String(r.message)),JSON.stringify(r));
 }));
if(!part||part==="despues")for(const profile of ["iPhone","Android","PC"].filter(want))for(const t of tools.filter(t=>(!only||only.includes(t.name))&&["effect","draft"].includes(t.kind)))
 jobs.push(()=>check(`otra frase después ${profile} ${t.name}`,async()=>{
  const {results}=await talk("voz",profile,[{text:"Busca a Ficha Ficticia",name:"find_patient",args:{fullName:"Ficha Ficticia"}},{text:NEUTRAL,name:t.name,args:t.args,late:"el jueves viene mi hermana",open:true}]),r=results.at(-1);
  assert.ok(!r?.blocked||byState.test(String(r.message)),JSON.stringify(r));
 }));
const short={removeScope:"single",day},withId=args=>r=>({...args,confirmationId:r.confirmationId});
const mail={agendaRef:"app:1",patientId:101,day,time:"10:00"};
const talks=[
 ["desbloqueo: «sí» con la llamada abreviada","remove_agenda_block",short,"Sí",1],
 ["desbloqueo: «sí, dale»","remove_agenda_block",short,"Sí, dale",1],
 ["desbloqueo: «no»","remove_agenda_block",short,"No",0],
 ["desbloqueo sin fecha dicha: «sí»","remove_agenda_block",short,"Sí",1,"Desbloquea ese día"],
 ["desbloqueo sin fecha dicha: «no»","remove_agenda_block",short,"No",0,"Desbloquea ese día"],
 ["desbloqueo: otra fecha","remove_agenda_block",short,"Mejor el 8 de julio de 2099",0],
 ["desbloqueo: no se entiende la respuesta","remove_agenda_block",short,"Qué rico el café",0],
 ["desbloqueo: negativa inicial","remove_agenda_block",short,null,0,"No, déjalo así"],
];
if(!part||part==="dialogos"){
 if(!only||only.includes("manage_clinic_operations"))addTariffReplyChecks({jobs,check,talk,want});
 for(const [mode,profile] of [["voz","iPhone"],["voz","Android"],["voz","PC"],["chat","PC"],["chat","Android"]].filter(x=>want(x[1]))){
  for(const [label,name,args,answer,writes,first] of talks)jobs.push(()=>check(`${mode} ${profile} ${label}`,async()=>{
   const steps=[{text:first??NEUTRAL,name,args}];if(answer)steps.push({text:answer,name,args:withId(args)});
   const {results,posts,errors}=await talk(mode,profile,steps);
   if(answer){assert.equal(results[0].needsVoiceConfirmation,true,JSON.stringify(results));assert.match(results[0].question,/Box A.*7 de julio.*10:00 a 11:00/);}
   else assert.ok(!results[0].needsVoiceConfirmation,JSON.stringify(results));
   assert.equal(posts.length,writes,JSON.stringify(results));
   if(writes){assert.equal(posts[0].args.blockId,1);assert.equal(posts[0].args.revision,"r1");}
   assert.deepEqual(errors,[]);
  }));
  // Repetir o apurar la orden no la corrige; lo que se oiga después no la rechaza: se hace o se pregunta. Solo un «no» la detiene.
  const make={boxName:"Box A",day,start:"10:00",end:"11:00",reason:"Texto de prueba",repeat:"none",previewToken:"r1"};
  const visit={patientId:101,fullName:"Ficha Ficticia",day,time:"10:00",minutes:30,reason:"Control",boxName:"Box A"};
  const cases=[
   ["remove_agenda_block",short,"Desbloquea el 7 de julio de 2099",[["desbloquéalo","hace"],["pero ahora","hace"],["Sí, desbloquéalo","hace"],["perdón, el 8 de julio","pregunta"],["no, no lo desbloquees","nada"],["pero cancélalo por favor","nada"],["pero alto","nada"],["pero cancela el desbloqueo por favor","nada"]]],
   ["create_agenda_block",make,"Bloquea el 7 de julio de 2099 de 10 a 11",[["bloquéalo","hace"],["pero ahora","hace"],["no, no lo bloquees","nada"]]],
   ["create_appointment",visit,"Agenda a Ficha Ficticia el 7 de julio de 2099 a las 10",[["agéndala","hace"],["pero ahora","hace"],["no, no la agendes","nada"]]],
  ];
  for(const [name,args,order,tails] of cases)for(const [tail,want] of tails.filter(x=>mode==="voz"||x[1]!=="nada"||name!=="create_appointment"))for(const when of mode==="voz"?["junto","después"]:["junto"])
   jobs.push(()=>check(`${mode} ${profile} ${name} «… ${tail}» ${when}`,async()=>{
    const first=mode==="voz"&&name==="create_appointment"?[{text:"Busca a Ficha Ficticia",name:"find_patient",args:{fullName:"Ficha Ficticia"}}]:[];
    const {results,posts}=await talk(mode,profile,[...first,when==="junto"?{text:order+", "+tail,name,args}:{text:order,name,args,late:tail,open:true}]);
    const r=results.at(-1),wrote=posts.filter(p=>p.name===name).length,asks=!!(r.needsVoiceConfirmation||r.needsChoice||r.question);
    const detail=JSON.stringify({r,wrote});
    if(want==="nada")assert.equal(wrote,0,detail);
    else if(want==="pregunta")assert.ok(!wrote&&asks,detail);
    else assert.ok(wrote===1||asks&&when==="después",detail);
   }));
  if(mode==="voz")for(const [name,args,order] of cases)jobs.push(()=>check(`${mode} ${profile} ${name}: otra frase después, pregunta y «sí»`,async()=>{
    const first=name==="create_appointment"?[{text:"Busca a Ficha Ficticia",name:"find_patient",args:{fullName:"Ficha Ficticia"}}]:[];
    const {results,posts}=await talk(mode,profile,[...first,{text:order,name,args,late:"el jueves viene mi hermana",open:true},{text:"Sí",skip:r=>!r.confirmationId,name,args:withId(args)}]);
    assert.ok(results.every(r=>!r.blocked),JSON.stringify(results));
    assert.equal(posts.filter(p=>p.name===name).length,1,JSON.stringify(results));
   }));
  jobs.push(()=>check(`${mode} ${profile} desbloqueo: orden conocida no pregunta`,async()=>{
   const {results,posts}=await talk(mode,profile,[{text:"Desbloquea el 7 de julio de 2099",name:"remove_agenda_block",args:short}]);
   assert.equal(posts.length,1,JSON.stringify(results));
  }));
  if(mode==="chat")jobs.push(()=>check(`${mode} ${profile} una vista no desplaza la pregunta pendiente`,async()=>{
   const {results}=await talk(mode,profile,[{text:NEUTRAL,name:"remove_agenda_block",args:short},{text:NEUTRAL,name:"show_budget_draft",args:{}}]);
   assert.equal(results[0].needsVoiceConfirmation,true);assert.equal(results[1].shown,false);
   assert.equal(results[1].confirmationId,undefined,JSON.stringify(results));
  }));
  for(const [answer,sent] of [["Sí",1],["No",0],["No, por WhatsApp",0]])jobs.push(()=>check(`${mode} ${profile} correo de cita: «${answer}»`,async()=>{
   const {results,posts}=await talk(mode,profile,[...(mode==="voz"?[{text:"Busca a Ficha Ficticia",name:"find_patient",args:{fullName:"Ficha Ficticia"}}]:[]),{text:"Que le llegue el aviso",name:"send_appointment_email",args:mail},{text:answer,name:"send_appointment_email",args:withId(mail)}]);
   assert.equal(results.at(-2).needsVoiceConfirmation,true,JSON.stringify(results));
   assert.equal(posts.length,sent,JSON.stringify(results));
  }));
  if(mode==="voz"&&profile!=="PC")for(const [answer,shown] of [["Sí",true],["Sí, muéstramela",true],["No",false]])jobs.push(()=>check(`${mode} ${profile} mostrar pantalla: «${answer}»`,async()=>{
   const {results}=await talk(mode,profile,[{text:NEUTRAL,name:"show_app",args:{}},{text:answer,name:"show_app",args:withId({})}]);
   assert.equal(results[0].shown,false);assert.equal(results[0].question,"¿Te lo muestro en pantalla?",JSON.stringify(results));
   assert.equal(results[1].shown===true,shown,JSON.stringify(results));
  }));
 }
}
try{assert.ok(jobs.length,"El perfil solicitado no tenía recorridos");
await pool(jobs);}finally{await browser.close();}
console.log(done+" recorridos sin fallas, "+failures+" con fallas");
if(failures)process.exit(1);

// La identidad leída debe evitar la pregunta redundante en el chat del panel.
if(part==="dialogos" && !only) await import("./test-niza-ingreso-adjunto-browser.mjs");
