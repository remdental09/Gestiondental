// Panel real en tres perfiles. Transporte Live, audio y escrituras interceptados.
// Reproduce los tipos de respuesta de 8a31fb7a y ab843e47 sin atribuirles frases.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright-core");
const {build}=createRequire(require.resolve("vite/package.json"))("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 // Inyectar únicamente la respuesta del transcriptor. El panel conserva los
 // turnos, la autoridad del audio y todas las comprobaciones de la propuesta.
 import {TranscriptRecovery} from './lib/niza-transcript-recovery';
 const partial=TranscriptRecovery.prototype.partial;
 TranscriptRecovery.prototype.partial=function(...a){window.input=this.env;return partial.apply(this,a);};
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Agenda'}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
const profiles=[
 ["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],
 ["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]
];

const tool="remove_agenda_block";
const single={blockId:7,revision:"r1",removeScope:"single",day:"2099-07-07",start:"10:00",end:"11:00",repeat:"none",reason:"Prueba",boxName:"Box A"};
// d14a972c: lectura previa, intento inicial con parcial y respaldo a +660 ms.
// Las frases son de laboratorio. La confirmación anterior se sigue probando en series.
const series={...single,removeScope:"series",repeat:"weekly",until:"2099-08-31"};
const occurrence={...series,removeScope:"occurrence",occurrenceDay:"2099-07-14"};
// 8a39c33c: lista correcta, orden parcial y sin respaldo. Las frases y fechas
// solo prueban el filtro. El recorrido no contiene palabras del profesional.
const variants=[
 "Desbloquea solo el día 7 de julio de 2099",
 "Necesito que me desbloquees el día 7 de julio de 2099",
 "Desbloquea el día 7 de julio de 2099, que no voy a viajar",
 "Por razones técnicas, libera la agenda del 7 de julio de 2099",
];
// 7f9aaf01: el intento de retirar llegó después de crear y antes de volver
// a listar. La transcripción era final, sin palabras en la traza.
// 30-dic: Niza informa qué contestó la persona. Frases que ninguna lista conoce, sobre las acciones de agenda que se pueden deshacer.
const actions={
 remove_agenda_block:{day:"2099-07-07",removeScope:"single"},
 create_agenda_block:{...single,scope:"box",boxId:1,previewToken:"fixture",blockId:undefined,revision:undefined,removeScope:undefined},
 create_appointment:{fullName:"Ficha Ficticia",patientId:9,day:"2099-07-07",time:"10:00",minutes:30,reason:"Control"},
 move_app_appointment:{appointmentId:4,patientId:9,fullName:"Ficha Ficticia",day:"2099-07-07",time:"10:00"},
};
const declared=Object.keys(actions).flatMap(action=>[
 {answer:"Métele nomás",reply:"accepts",partial:true,writes:1},
 {answer:"Ya pues, si para eso te llamé",reply:"accepts",writes:1},
 {answer:"Obvio",reply:"accepts",later:"Abra la boca, por favor",newTurn:true,writes:1},
 {answer:"No, espera",reply:"accepts",writes:0},
 {answer:"Métele, pero el 8 de julio",reply:"accepts",partial:true,writes:0},
 {answer:"Métele nomás",reply:"accepts",later:"No, espera",newTurn:true,writes:0},
 {answer:"Sí",reply:"rejects",writes:0},
 {answer:"Sí",reply:"changes",partial:true,writes:0},
 {answer:"",reply:"accepts",writes:0},
 {answer:"Sí",writes:1},
].map(spec=>({...spec,declared:true,action})));
// 30-dic, 11:21: el motivo dado después de bloquear o desbloquear se guarda en ese mismo cambio, en un paso.
const reasons=["create_agenda_block",tool].flatMap(action=>[
 ...(action==="create_agenda_block"?[{answer:"Por capacitación",reason:"capacitación",writes:1,edited:true}]:[]),
 {answer:"Sí, por vacaciones",reason:"vacaciones",writes:1},
 {answer:"No atiendo pacientes ese día",reason:"no atiendo pacientes ese día",partial:true,writes:1},
 {answer:"Reunión de equipo",reason:"reunión de equipo",partial:true,later:"Gracias",newTurn:true,writes:1},
 {answer:"No, gracias",reason:"no",writes:0},
 {answer:"No, déjalo así",reason:"sin motivo",partial:true,writes:0},
 {answer:"Por vacaciones",reason:"vacaciones",orphan:true,writes:0},
].map(spec=>({...spec,reasoned:true,action})));
// 0a775019: botón Detener, consulta vacía, preparación y primer intento de bloqueo.
 // La traza solo identifica el tipo de orden. Las palabras y la fecha son controles.
const cases=process.env.PAUSE_ONLY?[{pause:true,early:true},{pause:true,partial:true},{pause:true,partial:false},{pause:true,partial:true,withdraw:true}]:[
 ...reasons,
 ...declared,
 {direct:true,route:true,order:"Desbloquea el 7 de julio de 2099",writes:0},
 // 29-dic: lo que se oye después de la orden solo la detiene si la niega o la cambia. Igual al bloquear y al desbloquear.
 {direct:true,unison:true,order:"Desbloquea el 7 de julio de 2099",compact:true,newTurn:true,later:"Gracias",writes:1,reads:1},
 {direct:true,unison:true,createOnly:true,order:"Bloquea el 7 de julio de 2099",noise:true,correction:"Gracias",writes:1},
 {direct:true,unison:true,order:"Sí, libera el 7 de julio de 2099, que tengo un paciente",compact:true,writes:1,reads:1},
 {direct:true,unison:true,order:"No, desbloquea el 7 de julio de 2099",compact:true,partial:true,writes:1,reads:1},
 {direct:true,unison:true,order:"Desbloquea el 7 de julio de 2099",compact:true,newTurn:true,later:"No, mejor el 8 de julio de 2099",writes:0,reads:1},
 // Orden completada por el respaldo y luego un corte o el eco de Niza, sin palabras nuevas.
 {direct:true,unison:true,order:"Quita el bloqueo del 7 de julio de 2099",compact:true,backup:0,echo:true,writes:1,reads:1},
 {direct:true,unison:true,order:"No quites el bloqueo del 7 de julio de 2099",prefix:"No quites",compact:true,backup:0,echo:true,writes:0,reads:0},
 // 2e2c62ee y 9a619963: espera con entrada sin resolver y reintento tras una negativa.
 // Los recorridos conservan los tiempos técnicos. Las frases son de laboratorio.
 {direct:true,order:"Vuelve a desbloquear el 7 de julio de 2099",compact:true,partial:true,writes:1,reads:1},
 {direct:true,order:"Vuelve a desbloquear el 7 de julio de 2099",compact:true,noise:true,writes:1,reads:1},
 {direct:true,order:"Quita el bloqueo del 7 de julio de 2099 por razones técnicas",compact:true,backup:660,writes:1,reads:1},
 {direct:true,order:"No vuelvas a desbloquear el 7 de julio de 2099",compact:true,writes:0,reads:0},
 {direct:true,createOnly:true,order:"Bloquea el 7 de julio de 2099",noise:true,writes:1},
 {direct:true,createOnly:true,order:"Bloquea el 7 de julio de 2099",partial:true,writes:1},
 {direct:true,createOnly:true,order:"Bloquea el 7 de julio de 2099",noise:true,cancel:true,writes:0},
 {direct:true,createOnly:true,order:"Bloquea el 7 de julio de 2099",noise:true,correction:"El 8 de julio de 2099",asks:true,writes:0},
 {direct:true,createOnly:true,order:"No bloquees el 7 de julio de 2099",writes:0},
 {direct:true,createOnly:true,order:"Desbloquea el 7 de julio de 2099",writes:0},
 {direct:true,created:true,order:"Desbloquea ese día",compact:true,writes:1,reads:1},
 {direct:true,created:true,order:"Desbloquea ese día",compact:true,replaced:true,writes:0,reads:1},
 {direct:true,order:"Desbloquea el 7 de julio de 2099",compact:true,writes:1,reads:1},
 {direct:true,order:"Desbloquea el 7 de julio de 2099 porque no viajo",compact:true,partial:true,writes:1,reads:1},
 {direct:true,order:"Desbloquea el 14 de julio de 2099",compact:true,occurrence:true,writes:1,reads:1},
 {direct:true,order:"Desbloquea el 7 de julio de 2099",compact:true,multiple:true,writes:0,reads:1},
 {direct:true,order:"Desbloquea ese día",compact:true,asks:true,writes:0,reads:1},
 {direct:true,order:"No desbloquees el 7 de julio de 2099",compact:true,writes:0,reads:0},
 {direct:true,order:"Desbloquea el 7 de julio de 2099",compact:true,offline:true,writes:0,reads:1},
 {direct:true,order:"Desbloquea el 7 de julio de 2099",compact:true,later:"No, espera",repeatWithdrawn:true,writes:0,reads:1},
 {direct:true,order:"Desbloquea el 7 de julio de 2099",compact:true,newTurn:true,later:"No, espera",writes:0,reads:1},
 ...variants.flatMap(order=>[true,false].map(partial=>({order,partial,writes:1}))),
 {order:"Desbloquea ese día",compact:true,partial:true,writes:1},
 {order:"Desbloquea ese día porque se abrió la agenda",compact:true,writes:1},
 {order:"Desbloquea ese día porque la reunión a las 10 se canceló",compact:true,writes:1},
 {order:"Recuérdame desbloquear ese día",compact:true,writes:0},
 {order:"Desbloquea ese día porque no viajo, solo en el Box B",compact:true,writes:0},
 {order:"Desbloquea el 8",compact:true,writes:0},
 {order:"Desbloquea ese día",compact:true,partial:true,repair:true,writes:1},
 {order:"Desbloquea la agenda del doctor Prueba Ficticia el 7 de julio de 2099",professional:true,compact:true,partial:true,writes:1},
 {order:"Desbloquea el 7 de julio de 2099 la agenda del doctor Prueba Ficticia",professional:true,compact:true,writes:1},
 {order:"Desbloquea la agenda del doctor Prueba el 7 de julio de 2099",professional:true,compact:true,writes:0},
 {order:"Desbloquea la agenda del doctor Prueba Ficticia el 8 de julio de 2099",professional:true,compact:true,writes:0},
 {order:"Desbloquea el día 14 de julio de 2099",compact:true,occurrence:true,writes:1},
 {order:"Desbloquea ese día",compact:true,multiple:true,writes:0},
 {order:"Desbloquea ese día",compact:true,partial:true,later:"No lo desbloquees",writes:0},
 {order:"Desbloquea solo la tarde",compact:true,writes:0},
 {order:"¿Cómo puedo desbloquear ese día?",compact:true,writes:0},
 {order:"Desbloquea ese día",compact:true,change:{revision:"otra"},writes:0},
 {order:"Desbloquea el día",writes:1},
 {order:"Desbloquea el día porque no viajo, mejor pasado mañana",writes:0},
 {order:"Desbloquea el 8/7",writes:0},
 {order:"Desbloquea el 7/7/2099 porque el 8/7 viajo",writes:1},
 {order:"Desbloquea el día porque ya no tengo reunión",reason:"Ya no hay reunión",writes:1},
 {order:"Libera el día 7 de julio de 2099",partial:true,writes:1},
 {order:"Quita el bloqueo de ese día por razones técnicas",backup:660,writes:1},
 {order:"Desbloquea el 14 de julio de 2099",occurrence:true,writes:1},
 {order:"No desbloquees el día",writes:0},
 {order:"Desbloquea el día",later:"No, espera",partial:true,writes:0},
 {order:"¿Qué día está bloqueado?",writes:0},
 {order:"Desbloquea ese día",multiple:true,writes:0},
 {order:"Desbloquea ese día",change:{revision:"vieja"},writes:0},
 {order:"Desbloquea ese día",change:{start:"09:00"},writes:0},
 {order:"Desbloquea el 8 de julio de 2099",writes:0},
 {order:"Desbloquea el día",change:{answer:"sí"},writes:0},
 {order:"Desbloquea ese día",partial:true,later:"Desbloquea ese día, mejor no",writes:0},
 {order:"Desbloquea el día",missing:true,writes:0},
 {order:"Desbloquea solo la mañana",writes:0},
 {order:"Desbloquea de 10:00 a 10:30",writes:0},
 {order:"Desbloquea el día si es posible",writes:0},
 {order:"Por razones técnicas, desbloquea el día",writes:1},
 {order:"Niza, desbloquea ese día para el Box A",writes:1},
 {order:"Desbloquea ese día para el Box B",writes:0},
 {answer:"Sí, desbloquéalo",partial:true,writes:1},
 {answer:"Sí, quita el bloqueo",writes:1,omitId:true},
 {answer:"Sí, elimínalo",writes:1},
 {answer:"No lo desbloquees",partial:true,writes:0},
 {answer:"Sí, pero otro día",writes:0},
 {answer:"Sí",change:{removeScope:"single"},writes:0},
 {answer:"Sí",change:{revision:"r2"},writes:0},
 {answer:"Sí",later:"No, espera",partial:true,writes:0},
 {answer:"",retry:true,writes:1},
 {answer:"Sí, desbloquéalo",backup:0,writes:1},
 {answer:"Sí, quita el bloqueo",backup:339,writes:1},
 {answer:"Sí, pero mañana",backup:339,writes:0},
 {answer:"Sí",change:{confirmationId:"equivocado"},writes:0},
 {answer:"Sí",change:{answer:"sí"},writes:0},
 {answer:"Sí",change:{start:"09:00"},writes:0},
 {answer:"Sí, claro",writes:1},
 {answer:"Sí, perfecto",partial:true,writes:1},
 {answer:"Sí, dale, hazlo",backup:339,writes:1},
 {answer:"Sí, perfecto, pero mañana",writes:0},
 {answer:"Sí, claro, a las tres",partial:true,writes:0},
 {answer:"Sí, dale, hazlo para toda la serie",backup:339,writes:0},
 // 30-dic, 9:55: la respuesta se coteja con la pregunta y cada duda vuelve a preguntar, sin quedar en silencio.
 {second:true,answer:"Sí, desbloquea el 7 de julio",partial:true,writes:1},
 {second:true,answer:"Sí po",partial:true,writes:1},
 {second:true,answer:"Claro",writes:1},
 {second:true,answer:"¿Me desbloqueas el 7 de julio?",partial:true,writes:1},
 {second:true,answer:"Sí, desbloquea el 8 de julio",writes:0},
 {second:true,answer:"Sí, está bloqueado",partial:true,writes:0},
 {second:true,doubts:["¿Qué día es?","Eh, a ver","¿Cuál era?"],answer:"Sí, desbloquéalo",partial:true,writes:1},
];
let failures=0;
try {
 for(const [profile,userAgent] of profiles){
  if(process.env.WEBKIT&&profile!=="iPhone"||process.env.PROFILE&&profile!==process.env.PROFILE)continue;
  const mobile=profile!=="PC";
  for(let i=0;i<cases.length;i+=3)await Promise.all(cases.slice(i,i+3).filter(spec=>(!process.env.BACKUP_ONLY||spec.backup!==undefined)&&(!process.env.DIRECT_ONLY||spec.direct)&&(!process.env.UNISON_ONLY||spec.unison)&&(!process.env.SECOND_ONLY||spec.second)&&(!process.env.DECLARED_ONLY||spec.declared)&&(!process.env.REASON_ONLY||spec.reasoned)).map(async spec=>{
   const args=spec.declared?single:spec.reasoned?{...single,reason:"Bloqueado"}:spec.createOnly?{...single,reason:"Bloqueado"}:spec.professional?{...single,boxName:"Profesional: Prueba Ficticia"}:spec.order?(spec.occurrence?occurrence:single):series;
   const page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
   page.setDefaultTimeout(14000);
   const errors=[],saved=[],writes=[],reads=[],createdRows=[],others=[];page.on("pageerror",e=>errors.push(e.message));
   try{
   await page.route("**/*",async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
    const body=req.postData()?.startsWith("{")?req.postDataJSON():{};
    if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",sdp:"v=0",startupSeeded:true,engines:null}});
    if(path==="/api/live/action"&&body.name==="set_agenda_block_reason"){
     saved.push(body);
     return route.fulfill({json:{saved:true,verified:true,operation:body.args.operation,blockId:body.args.blockId,reason:body.args.reason}});
    }
    if(path==="/api/live/action"&&body.name===tool){
     writes.push(body);
     return route.fulfill({json:{removed:true,saved:true,verified:true,blockId:args.blockId,...(args.occurrenceDay?{occurrenceDay:args.occurrenceDay,seriesPreserved:true}:{})}});
    }
    if(path==="/api/live/action"&&body.name==="create_agenda_block"){
     createdRows.push(body);
     return route.fulfill({json:{saved:true,verified:true,...(body.args.editBlockId?{edited:true}:{}),block:{...args,id:args.blockId}}});
    }
    if(path==="/api/live/action"&&["create_appointment","move_app_appointment"].includes(body.name)){
     others.push(body);
     return route.fulfill({json:{saved:true,created:true,moved:true,verified:true}});
    }
    if(spec.pause&&path==="/api/live/action"&&body.name==="preview_agenda_block")
     return route.fulfill({json:{ready:true,previewToken:"fixture",conflicts:[]}});
    if(path==="/api/live/action"&&body.name==="list_agenda_blocks"){
     if(spec.pause){
       if(!reads.length)await new Promise(resolve=>setTimeout(resolve,1100));
       reads.push(body.args);
       return route.fulfill({json:{total:0,blocks:[]}});
     }
     reads.push(body.args);
     if(spec.direct&&spec.later)await new Promise(resolve=>setTimeout(resolve,750));
     if(spec.offline)return route.fulfill({status:503,json:{error:"Prueba sin conexión"}});
     return route.fulfill({json:{total:spec.multiple?2:1,blocks:[{...args,id:spec.replaced?99:args.blockId,...(spec.professional?{professionalId:31}:{})},...(spec.multiple?[{...args,id:17}]:[])]}});
    }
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
  await page.waitForFunction(()=>window.live&&window.testRemote);
  if(spec.backup!==undefined)await page.waitForTimeout(400);
  let seq=0;
  const call=async(name,args,text,options={})=>{
   const id="response-"+(++seq),item={type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+seq};
   await page.evaluate(({id,item,text,options})=>{
    window.receipt=null;
    const words=()=>{
      if(!text)return;
      const item_id="said-"+id;
      if(options.afterBackup){
        window.input.newVoice();
        mock.emit({type:"input_audio_buffer.speech_started",item_id});
      }
      mock.emit({type:"session.input_transcript.delta",delta:options.prefix||text,item_id});
      if(options.backup!==undefined){
        const stamp=window.input.stamp();
        const recover=()=>{
          if(stamp?.question)window.input.sameAnswer(stamp.partial,text);
          if(!stamp||!window.input.accept(stamp,text))throw Error("Respaldo de prueba fuera del turno");
          if(options.echo)window.input.suspendAuthority();
        };
        if(options.backup)setTimeout(recover,options.backup);else recover();
      }else if(!options.partial)mock.emit({type:"session.input_transcript.done",transcript:text,item_id});
    };
    if(options.early)mock.emit({type:"input_audio_buffer.speech_started",item_id:"said-"+id});
    if(!options.late&&!options.early)words();
    if(options.noise){
      const item_id="mic-"+id;
      mock.emit({type:"input_audio_buffer.speech_started",item_id});
      mock.emit({type:"input_audio_buffer.speech_stopped",item_id});
      if(options.cancel||options.correction)setTimeout(()=>mock.emit({type:"session.input_transcript.done",item_id,transcript:options.correction||"No, espera"}),330);
    }
    mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
    if(options.early)words();
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item}});
    if(options.late)setTimeout(words,200);
    if(options.later)setTimeout(()=>{
      const item_id=(options.newTurn?"changed-":"said-")+id;
      if(options.newTurn)mock.emit({type:"input_audio_buffer.speech_started",item_id});
      mock.emit({type:"session.input_transcript.done",transcript:options.later,item_id});
    },options.laterAt??300);
   },{id,item,text,options});
   await page.waitForFunction(()=>!!window.receipt);
   return page.evaluate(id=>{mock.emit({type:"response.event",event:{type:"response.done",response:{id}}});return window.receipt},id);
  };

  if(spec.pause){
    const day=single.day,request=actions.create_agenda_block;
    const pending=call("list_agenda_blocks",{from:day,to:day},"Consulta mis bloqueos");
    await page.getByTestId("niza-stop").click({timeout:4500});
    await pending;
    await call("list_agenda_blocks",{from:day,to:day},"");
    const before=await call("create_agenda_block",request,"Gracias");
    assert.ok(before.blocked&&createdRows.length===0,JSON.stringify(before));
    const words="Bloquea el 7 de julio de 2099 de 10 a 11";
    await call("preview_agenda_block",{...request,previewToken:undefined},spec.early?"":words,
      {partial:spec.partial,...(spec.withdraw?{later:words+", no, espera"}:{})});
    const result=await call("create_agenda_block",request,spec.early?words:"",{early:spec.early});
    assert.equal(createdRows.length,spec.withdraw?0:1,JSON.stringify(result));
    if(!spec.withdraw)assert.equal(result.verified,true,JSON.stringify(result));
    assert.deepEqual(errors,[]);
    console.log("OK",profile,JSON.stringify(spec));return;
  }
  if(spec.reasoned){
    const removing=spec.action===tool;
    if(!spec.orphan){
      const changed=await call(spec.action,removing?{day:args.day,removeScope:"single"}:{...args,scope:"box",boxId:1,previewToken:"fixture"},removing?"Desbloquea el 7 de julio de 2099":"Bloquea el 7 de julio de 2099");
      assert.equal(changed.verified,true,JSON.stringify(changed));
      if(spec.edited){
        const edited=await call(spec.action,{...args,scope:"box",boxId:1,editBlockId:args.blockId,editRevision:args.revision,previewToken:"revisión"},"");
        assert.equal(edited.verified,true,JSON.stringify(edited));
        assert.equal(edited.optionalReasonQuestion,undefined);
      }
      await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta}),changed.optionalReasonQuestion);
    }
    const before=reads.length;
    const result=await call("set_agenda_block_reason",{reason:spec.reason},spec.answer,{partial:spec.partial,later:spec.later,newTurn:spec.newTurn});
    assert.equal(saved.length,spec.writes,JSON.stringify(result));
    if(spec.writes){
      assert.equal(result.verified,true,JSON.stringify(result));
      assert.deepEqual(saved[0].args,{reason:spec.reason,blockId:args.blockId,operation:removing?"removed":"created",...(removing?{}:{day:args.day,start:args.start,end:args.end})});
      assert.equal(saved[0].approved,true);
      // Un reintento no vuelve a escribir.
      await call("set_agenda_block_reason",{reason:spec.reason},"");
      assert.equal(saved.length,1);
    }
    if(spec.orphan)assert.equal(result.needsBlock,true,JSON.stringify(result));
    assert.equal(reads.length,before);
    assert.equal(writes.length+createdRows.length,spec.orphan?0:spec.edited?2:1);
    assert.deepEqual(errors,[]);
    console.log("OK",profile,JSON.stringify(spec));return;
  }
  if(spec.declared){
    const args=JSON.parse(JSON.stringify(actions[spec.action]));
    const orders={remove_agenda_block:"Desbloquea ese día",create_agenda_block:"Bloquea el 7 de julio de 2099 de 10 a 11",create_appointment:"Agenda a Ficha Ficticia el 7 de julio de 2099 a las 10",move_app_appointment:"Mueve la cita de Ficha Ficticia al 7 de julio de 2099 a las 10"};
    // Otra frase después de la orden deja una duda: SpeakDent pregunta con los datos exactos.
    const offer=await call(spec.action,args,orders[spec.action],spec.action==="remove_agenda_block"?{}:{later:"El jueves viene mi hermana",laterAt:20,newTurn:true,partial:true});
    assert.ok(offer.confirmationId&&offer.question,JSON.stringify(offer));
    const done=()=>writes.length+createdRows.length+others.length;
    assert.equal(done(),0);
    await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta}),offer.question);
    const result=await call(spec.action,{...args,confirmationId:offer.confirmationId,...(spec.reply?{professionalReply:spec.reply}:{})},spec.answer,{partial:spec.partial,later:spec.later,newTurn:spec.newTurn});
    assert.equal(done(),spec.writes,JSON.stringify(result));
    for(const body of [...writes,...createdRows,...others]){assert.equal(body.args.professionalReply,undefined);assert.equal(body.approved,true);}
    assert.deepEqual(errors,[]);
    console.log("OK",profile,JSON.stringify(spec));return;
  }
  const backup=spec.backup!==undefined;
  if(spec.order){
    const day=args.occurrenceDay??args.day;
    const request=spec.compact?{day,removeScope:args.removeScope,...(spec.occurrence?{occurrenceDay:day}:{}),...spec.change}:
      {...args,reason:spec.reason,...spec.change};
    if(spec.route){
      const read=await call("press_button",{label:"Desbloquear"},spec.order);
      assert.equal(read.blocks?.length,1,JSON.stringify(read));
      assert.equal(writes.length+createdRows.length,0);
      assert.deepEqual(errors,[]);
      console.log("OK",profile,JSON.stringify(spec));return;
    }
    if(spec.createOnly){
      const created=await call("create_agenda_block",{...args,scope:"box",boxId:1,previewToken:"fixture"},spec.order,spec);
      assert.equal(createdRows.length,spec.writes,JSON.stringify(created));
      assert.equal(writes.length,0);
      assert.equal(!!created.needsVoiceConfirmation,!!spec.asks);
      if(spec.writes){assert.ok(created.verified);assert.ok(createdRows[0].approved);assert.equal(created.optionalReasonQuestion,"¿Quiere agregar un motivo?");}
      assert.deepEqual(errors,[]);
      console.log("OK",profile,JSON.stringify(spec));return;
    }
    if(spec.created){
      const created=await call("create_agenda_block",{...args,scope:"box",boxId:1,previewToken:"fixture"},"Bloquea el 7 de julio de 2099");
      assert.equal(created.verified,true,JSON.stringify(created));
    }
    if(!spec.direct){
    const read=await call("list_agenda_blocks",{from:day,to:day},spec.missing?"Consulta ese día":spec.order,
      {partial:spec.partial,backup:spec.backup,prefix:backup?"Quita el bloqueo":undefined});
    assert.equal(read.total,spec.multiple?2:1,JSON.stringify(read));
    }
    if(spec.repair){
      const stale=await call(tool,{...request,revision:"vieja"},"");
      assert.equal(stale.reason,"unlock_revision",JSON.stringify(stale));
      assert.equal(writes.length,0);
    }
    const result=await call(tool,request,spec.direct||spec.later?spec.order:"",{partial:spec.partial,later:spec.later,newTurn:spec.newTurn,noise:spec.noise,...(spec.direct&&backup?{backup:spec.backup,echo:spec.echo,prefix:spec.prefix??"Quita el bloqueo"}:{})});
    assert.equal(!!(result.needsVoiceConfirmation||result.confirmationId),!!spec.asks,JSON.stringify(result));
    if(spec.writes){
      assert.equal(result.verified,true,JSON.stringify(result));
      assert.equal(result.optionalReasonQuestion,"¿Quiere agregar un motivo?");
      assert.equal(writes[0].approved,true);
      assert.deepEqual(writes[0].args,args);
      await call(tool,request,"");
    }
    assert.equal(writes.length,spec.writes,JSON.stringify(result));
    if(spec.direct)assert.deepEqual(reads,spec.reads?[{from:day,to:day}]:[],JSON.stringify(result));
    if(spec.repeatWithdrawn){
      const repeated=await call(tool,request,"");
      assert.equal(writes.length,0,JSON.stringify(repeated));
      assert.equal(reads.length,1,JSON.stringify(repeated));
      const renewed=await call(tool,request,"Libera el 7 de julio de 2099");
      assert.equal(renewed.verified,true,JSON.stringify(renewed));
      assert.equal(writes.length,1);
      assert.deepEqual(writes[0].args,args);
    }
    assert.deepEqual(errors,[]);
    console.log("OK",profile,JSON.stringify(spec));
    return;
  }
  const offer=await call(tool,args,"Desbloquea toda la serie de prueba",backup?{backup:0,prefix:"Desbloquea toda la serie"}:{});
  assert.ok(offer.confirmationId&&offer.question,JSON.stringify(offer));
  assert.equal(writes.length,0);
  const speak=()=>page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta}),offer.question);
  await speak();
  for(const doubt of spec.doubts??[]){
    const asked=await call(tool,{...args,confirmationId:offer.confirmationId},doubt,{partial:true});
    assert.ok(asked.message.includes(offer.question),doubt+JSON.stringify(asked));
    assert.equal(writes.length,0);
    await speak();
  }
  const approved={...args,...(spec.omitId?{}:{confirmationId:offer.confirmationId}),...spec.change};
  let result=await call(tool,approved,spec.answer,{partial:spec.partial,late:!spec.omitId&&!backup,later:spec.later,
    afterBackup:backup,backup:spec.backup,prefix:backup?"Sí":undefined});
  if(spec.retry){
    assert.equal(writes.length,0);
    assert.ok(result.message.includes(offer.question),JSON.stringify(result));
    await speak();
    const repeated=await call(tool,approved,"");
    assert.ok(!repeated.message.includes(offer.question),JSON.stringify(repeated));
    result=await call(tool,approved,"Sí, desbloquéalo",{partial:true});
  }
  if(spec.writes){
    assert.equal(result.verified,true,JSON.stringify(result));
    assert.equal(writes[0].approved,true);
    assert.deepEqual(writes[0].args,args);
    await call(tool,approved,"Sí");
  }
  assert.equal(writes.length,spec.writes,JSON.stringify(result));
  assert.deepEqual(errors,[]);
  console.log("OK",profile,JSON.stringify(spec));
  }catch(e){failures++;console.error("FALLA",profile,JSON.stringify(spec),String(e).slice(0,350),errors);}
  finally{await page.close();}
  }));
 }
 assert.equal(failures,0);
}finally{await browser.close();}
