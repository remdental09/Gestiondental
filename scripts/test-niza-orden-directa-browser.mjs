// Panel real, señal acústica sintética, GPT-Live y transcriptor simulados. Sin datos ni escrituras reales.
// Recorrido del PC del 26 de diciembre, 08:58: ingresar un paciente es una orden directa, sin «sí», y quedaba bloqueada
// cuando el respaldo de audio completaba la frase o cuando, después de ese respaldo, no llegaba el cierre.
// Recorrido del PC de las 10:31: OpenAI aplicó las herramientas sin confirmarlas y la función que GPT-Live llamó quedaba bloqueada.
import {createServer} from "node:http";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 import {liveDictationBridge} from './lib/live-dictation-bridge';
 window.saved=0;
 if(window.recipe)liveDictationBridge.register({patientId:101,isOpen:()=>!!window.pendingEvolution&&window.saved===0,
  pending:()=>window.pendingEvolution&&window.saved===0?{patientId:101,reviewId:'fixture',patientName:'Ficha Ficticia'}:null,
  prepare:async()=>({prepared:true,shown:false,saved:false,message:'Propuesta'}),
  plan:()=>({found:true,ready:window.saved===0,reviewId:'fixture',revision:'rev1',patientName:'Ficha Ficticia',clinicalDate:'2026-12-24',title:'Control',body:'Relato de prueba',changes:{},message:'Propuesta'}),
  save:async request=>{
   await request.settle?.();
   if(!request.isCurrent()||request.canCommit?.()===false)return {saved:false,blocked:true};
   window.saved++;return {saved:true,verified:true,patientId:101};
  }});
 window.intakes=[];
 const intake=async(draft,save)=>{window.intakes.push(save);return {filled:true,created:false,inProgress:true,message:'Ingreso ficticio en curso'};};
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)} floating recordsReady onNewPatient={intake} onDocumentPatient={id=>({ok:true,patient:{id,name:'Ficha Ficticia',email:''},alerts:[]})} screen={window.recipe?{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}:{section:'Pacientes'}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-26T12:00:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
const phone={viewport:{width:390,height:850},isMobile:true,hasTouch:true};
const profiles=[
 ["PC",{userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",viewport:{width:1280,height:850}}],
 ["Android",{userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",...phone}],
 ["iPhone",{userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",...phone}]
];
const intake=["fill_new_patient_form",{name:"Ficha Ficticia"}],reminder=["create_reminder",{text:"Prueba ficticia",eventDate:"2030-01-10"}];
const review=["save_clinical_review",{patientId:101,reviewId:"fixture",revision:"rev1"}];
const recipe=["fill_clinical_document",{kind:"receta",patientId:101,save:true}];
// heard: palabras parciales. backup: lo que completa el respaldo. after: palabras nuevas tras retirarse la frase recuperada.
const consent={tool:["fill_clinical_document",{kind:"consentimiento",patientId:101,documentId:9,email:true}]};
const erase=["delete_reminder",{id:7}];
const cases=[
 // 27-dic: marcar piezas vale con la orden. `runs`: piezas escritas; sin orden oída o si borra un hallazgo, una pregunta (`asks`).
 ...[["Marca la 16 con corona","",1],["Marca la 16 con corona"," gracias",1],["Marca la 16 con corona"," no, espera",0],["Abre un poco más la boca","",0,true],["Marca la 16 sana","",0,true,"Sin hallazgos"]].map(([order,rest,runs,asks,status="Corona"])=>
  ({name:"odontograma con la orden: «"+order+rest+"»",tool:["mark_teeth",{patientId:101,fullName:"Ficha Ficticia",changes:[{tooth:"1.6",status}]}],chart:true,order,rest,runs,asks:!!asks})),
 // Lo que se oye en la misma frase mientras se relee la ficha, justo antes de escribir (solo el teléfono relee antes).
 ...[[", no marques nada",0],[", mejor la 15",0],[" gracias",1]].map(([meanwhile,runs])=>
  ({name:"odontograma con la orden, al releer: «"+meanwhile+"»",tool:["mark_teeth",{patientId:101,fullName:"Ficha Ficticia",changes:[{tooth:"1.6",status:"Corona"}]}],chart:true,order:"Marca la 16 con corona",rest:"",meanwhile,runs,asks:false,phoneOnly:true})),
 ...[
  ["corregir una imagen","Corrige la nota de esa imagen",["manage_patient_image",{patientId:101,imageId:5,operation:"update",metadata:{note:"Nota ficticia"}}],1],
  ["eliminar una imagen","Elimina esa imagen",["manage_patient_image",{patientId:101,imageId:5,operation:"delete"}],0],
  ["bloquear una hora","Bloquea el box el 10 de enero de 2030 de diez a once",["create_agenda_block",{boxId:1,boxName:"Box 1",day:"2030-01-10",start:"10:00",end:"11:00",repeat:"none",previewToken:"fixture"}],1],
  ["bloquear cada semana","Bloquea el box todas las semanas",["create_agenda_block",{boxId:1,boxName:"Box 1",day:"2030-01-10",start:"10:00",end:"11:00",repeat:"weekly",until:"2030-02-10",previewToken:"fixture"}],0],
  ["crear un box","Crea un box",["manage_clinic_operations",{action:"prepare",operation:"box_create",fields:{name:"Box ficticio",kind:"box",color:"#112233"}}],1],
  ["cambiar un precio","Cambia el precio",["manage_clinic_operations",{action:"prepare",operation:"tariff_price",fields:{code:"A1",price:1000}}],0]
 ].map(([label,order,tool,runs])=>({name:"la orden basta: "+label,tool,chart:true,order,rest:"",runs,asks:!runs})),
 // Sin aviso de «frase terminada» en ningún momento. Niza repite la eliminación sin decir a qué pregunta responde. `runs`: eliminaciones.
 ...[["Sí, elimínalo",1],["Sí",1],["Abre un poco más la boca",0],["No, déjalo",0],["-",0]].map(([heard,runs])=>({name:"una sola pregunta: «"+heard+"»",tool:erase,erase:true,heard,runs})),
 {name:"una sola pregunta: otro recordatorio",tool:erase,erase:true,heard:"Sí",other:true,runs:0},
 // Niza llama apenas oye la orden y el profesional sigue hablando.
 ...[["",1],["gracias",1],[" pero cambia la fecha",0],["no, espera",0],[" que cambie el filtro",1]].map(([rest,runs])=>({name:"pausa antes de guardar: «"+rest+"»",tool:reminder,rest,runs})),
 // Tras aceptar el envío se oye algo más, con el respaldo de audio completando la respuesta. `issued`: documentos emitidos.
 ...[["ruido",1],["gracias",1],["Abre un poco más la boca",1],["No lo mandes",0]].flatMap(([during,runs])=>[
  {name:"envío aceptado y luego «"+during+"»",...consent,heard:"Mándaselo",backup:"Mándaselo",during,runs},
  {name:"borrador emitido y luego «"+during+"»",...consent,heard:"Sí",backup:"Sí",during,runs,draft:true,issued:1}
 ]),
 {name:"envío repetido sin identificador",...consent,heard:"Mándaselo",backup:"Mándaselo",omitId:true,runs:1},
 {name:"envío repetido sin identificador y sin un «sí»",...consent,heard:"Abre un poco más la boca",backup:"Abre un poco más la boca",omitId:true,runs:0},
 // Recorrido real del iPhone, 18:43: la orden siguió en otro trozo y se anuló. `runs`: llega a preguntar.
 ...[["al paciente",1],["para que lo firme",1],["a otro correo",0],["no, no lo mandes",0]].map(([tail,runs])=>({name:"orden de envío que continúa: «"+tail+"»",...consent,heard:"-",backup:"-",tail,runs})),
 ...[["Mánd|aselo",1],["Sí,| no lo envíes",0],["A otro correo",0],["Mánd",0],["Mándaselo",0],["Mánd",1,"Mándaselo"]].map(([heard,runs,completion])=>({
   name:"consentimiento 18:44 / "+heard+(completion?" con respaldo":""),tool:["fill_clinical_document",{kind:"consentimiento",patientId:101,documentId:9,email:true}],heard,runs,
   backup:completion??heard.replaceAll("|","")
 })),
 ...["completed","done","ambigua","negativa","trozos","orden","escritura","no por trozos","sin palabras"].map(resume=>({name:"reanudación "+resume,tool:intake,resume})),
 {name:"recordatorio cuyo contenido lleva un «no»",tool:reminder,heard:"Recuérdame mañana que no le cobres el control a Ana",backup:"Recuérdame mañana que no le cobres el control a Ana",runs:1},
 {name:"recordatorio con un «no» sobre otros",tool:reminder,heard:"Recuérdame el viernes, no canceles los otros",backup:"Recuérdame el viernes, no canceles los otros",runs:1},
 {name:"ingreso con un campo que se deja vacío",tool:intake,heard:"Ingresa a Ficha Ficticia, no le pongas teléfono",backup:"Ingresa a Ficha Ficticia, no le pongas teléfono",runs:1},
 {name:"herramientas aplicadas sin confirmación",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba ficticia",runs:1,noAck:true},
 {name:"herramientas sin confirmación y negativa",tool:reminder,heard:"No crees el recordatorio",backup:"No crees el recordatorio",runs:0,noAck:true},
 {name:"recordatorio con negativa específica",tool:reminder,heard:"No crees el recordatorio",backup:"No crees el recordatorio",runs:0},
 {name:"ingreso con la frase completada por el respaldo",tool:intake,heard:"Ingresa a Ficha",backup:"Ingresa a Ficha Ficticia",runs:1},
 {name:"ingreso sin cierre después de un respaldo",tool:intake,heard:"Ingresa un paciente",backup:"Ingresa un paciente",after:"Ficha Ficticia, no registra teléfono",runs:1},
 {name:"ingreso retirado en la frase completada",tool:intake,heard:"No, no registres",backup:"No, no registres al paciente",runs:0},
 {name:"ingreso retirado después de un respaldo",tool:intake,heard:"Ingresa un paciente",backup:"Ingresa un paciente",after:"No lo registres",runs:0},
 {name:"recordatorio completado por el respaldo",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba ficticia",runs:1},
 {name:"recordatorio con una negativa",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",after:"No, espera",runs:0},
 // Palabras que llegan después de que Niza aceptó la orden: antes de su llamada, o con la orden todavía en la cola.
 ...[["por favor",1],["abre un poco más la boca",1],["no, no lo guardes",0],["a las once",0]].map(([late,runs])=>
  ({name:"tardío antes de la llamada: "+late,tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",late,runs})),
 ...[["por favor",2],["muchas gracias",2],["no, no lo guardes",1]].map(([late,runs])=>
  ({name:"tardío en la cola: "+late,tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",late,queued:true,runs})),
 // Recorrido real del iPhone, 13:14: la receta ya preparada no se guardó porque llegó un trozo de voz tras la orden.
 ...[["por favor",1],["abre un poco más la boca",1],["no, no la guardes",0],["mejor cada doce horas",0]].map(([late,runs])=>
  ({name:"tardío al guardar la receta: "+late,tool:recipe,heard:"Guárdala",backup:"Guárdala",late,runs})),
 {name:"tardío repetido por cortesía",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",late:"por favor",again:true,runs:1},
 // La misma respuesta de Niza trae dos veces la acción y entre medio se oye otra conversación (revisión del #1249).
 {name:"tardío repetido en la misma respuesta",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",late:"abre un poco más la boca",again:"misma",runs:1},
 // Recorrido real del iPhone, 16:19: una frase completada por el respaldo dejó sin permiso la propuesta y «guárdala» se bloqueó.
 ...[["¿Qué pieza anotaste?","Guárdala",1],["¿Qué pieza anotaste?","No| la guarda|ste,| guárdala",1],["¿Qué pieza anotaste?","No, espera| Guárdala",0],["¿Qué pieza anotaste?","Guárdala| No, espera",0],["¿Qué pieza anotaste?","No la guardaste, guárdala",1],["¿Qué pieza anotaste?","No la guardes",0],["¿Qué pieza anotaste?","No, la guardaste antes",0],["¿Qué pieza anotaste?","Corrige la pieza",0]].map(([heard,after,runs])=>
  ({name:"evolución: «"+heard+"» y luego «"+after+"»",tool:review,heard,backup:heard,after,runs})),
 // Recorrido real del iPhone, 27-dic 02:03: evolución y odontograma en la misma orden, y Niza llamó a guardar un periodontograma.
 {name:"dos órdenes: evolución y odontograma",tool:review,heard:"Guárdala y agrega la pieza 16 en el odontograma",backup:"Guárdala y agrega la pieza 16 en el odontograma",runs:1,says:/odontograma: hazlo ahora con mark_teeth/},
 {name:"dos órdenes: el «no» sigue deteniendo",tool:review,heard:"No la guardes y marca el odontograma",backup:"No la guardes y marca el odontograma",runs:0},
 {name:"dos órdenes: periodontograma que nadie pidió",tool:["save_periodontal_exam",{patientId:101,fullName:"Ficha Ficticia",teeth:{}}],heard:"Marca la 16 en el odontograma",backup:"Marca la 16 en el odontograma",runs:0,says:/No pidió un periodontograma.*get_clinical_review_plan.*fixture/},
 // Recorrido real de Android, 18:10: tras guardar, Niza llamó a mostrar la aplicación y se bloqueó por no reconocer la petición.
 ...[["¿Me muestras la evolución?",1],["Perfecto| muéstra|mela",1],["Me gustaría ver cómo quedó",1],["Muéstrame la evolución",1],["No me la muestres",0],["Gracias",0],["Abre la ficha y dime la última evolución",0]].map(([heard,runs])=>
  ({name:"vista: «"+heard+"»",tool:["show_app",{}],heard,backup:heard.replaceAll("|",""),runs,phoneOnly:true})),
 {name:"recordatorio y luego un ruido sin palabras",tool:reminder,heard:"Recuérdame la prueba",backup:"Recuérdame la prueba",after:"",runs:1}
].filter(c=>!process.env.CASE||c.name.includes(process.env.CASE));
let failed=0;
try{
 for(const [profile,options] of profiles.filter(([p])=>!process.env.PROFILE||p===process.env.PROFILE))for(let i=0;i<cases.length;i+=2)await Promise.all(cases.slice(i,i+2).map(async({chart,order,asks,meanwhile,erase:erasing,says,other,rest,during,draft,issued:issues=0,omitId,tail,name,tool:[toolName,args],heard,backup,after,runs,noAck,resume,late,queued,again,phoneOnly})=>{
  if((resume||phoneOnly)&&profile==="PC")return;
  const page=await browser.newPage(options);page.setDefaultTimeout(25000);
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  let uploads=0,reminders=0,item=null,folios=0,document=null;const isRecipe=toolName==="fill_clinical_document",isReview=["save_clinical_review","save_periodontal_exam"].includes(toolName);
  const delivery=args.email===true;
  const to="test@example.invalid";
  let sent=0,previews=0,issued=0,deleted=0,marks=0,note="",heardMeanwhile=false;
  // Voz nueva en el micrófono entre la autorización y el envío; con palabras, salvo el ruido.
  const interrupt=async()=>{
   await page.evaluate(()=>{voiceGain.gain.value=.15});await page.waitForTimeout(400);
   if(during!=="ruido")await page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta,event_id:"during",start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300}),during);
   await page.evaluate(()=>{voiceGain.gain.value=0});
  };
  if(delivery)document={id:9,patientId:101,status:draft?"borrador":"emitido",verifyToken:"fixture",registration:{qrUrl:"fixture"},kind:"consentimiento",createdAt:"2030-01-01T00:00:00Z",title:"Consentimiento",content:"{}"};
  const handle=async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/audio-transcription"){
    if(request.method()==="DELETE")return route.fulfill({json:{cancelled:true}});
    uploads++;return route.fulfill({json:{text:uploads===1?backup:""}});
   }
   const body=request.postData()?.startsWith("{")?request.postDataJSON():{};
   if(path==="/api/live/session")return route.fulfill({json:{sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true,engines:noAck||resume?{tools:["select_engine","create_reminder"].map(name=>({type:"function",name})),instructions:{directo:"d",clinico:"c",gestion:"g",presupuestos:"p",todos:"t"}}:null}});
   if(chart&&path==="/api/clinical")return route.fulfill({json:{clinicalImages:[{id:5,patientId:101,name:"Foto ficticia",kind:"Radiografía",tooth:null,note}]}});
   if(chart&&path==="/api/images/5"){marks++;note=body.metadata?.note??note;return route.fulfill({json:{ok:true}});}
   if(chart&&path==="/api/box"){if(request.method()!=="GET")marks++;return route.fulfill({json:{boxes:marks?[{id:1,name:"Box ficticio",kind:"box",color:"#112233",enabled:true}]:[],box:{id:1,name:"Box ficticio",kind:"box",color:"#112233",enabled:true}}});}
   if(chart&&path==="/api/live/action"&&body.name==="create_agenda_block"){marks++;return route.fulfill({json:{ok:true,saved:true,verified:true,block:{id:1}}});}
   if(meanwhile&&!heardMeanwhile&&path==="/api/live/action"&&body.name==="get_dental_chart"){
    heardMeanwhile=true;
    await page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta,start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+200}),meanwhile);
    await page.waitForTimeout(150);
   }
   if(chart&&path==="/api/live/action"&&body.name==="get_dental_chart")
    return route.fulfill({json:{found:true,patient:{id:101,name:"Ficha Ficticia"},odontogram:{teeth:marks?{16:"Corona"}:{}},odontogramUpdatedAt:marks?"v2":"v1"}});
   if(chart&&path==="/api/live/action"&&body.name==="set_tooth_status"){
    assert.equal(body.args.toothFDI,16);assert.equal(body.approved,true);marks++;
    return route.fulfill({json:{saved:true,verified:true,patientId:101,chartVersion:"v2"}});
   }
   if(path==="/api/live/action"&&body.name==="find_patient")return route.fulfill({json:{mobileIdentified:"name",matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]}});
   if(path==="/api/recordatorios"){
    if(body.action==="remove")deleted++;
    if(body.action==="create"){if(queued&&!reminders)await new Promise(resolve=>setTimeout(resolve,1300));reminders++;item={id:1,text:body.text};}
    return route.fulfill({json:{ok:true,item,items:item?[item]:[]}});
   }
   if(delivery&&path==="/api/documentos/enviar"&&request.method()==="GET"){
    previews++;
    if(during&&!draft&&previews===2)await interrupt();
    if(name.startsWith("consentimiento")&&heard==="Mándaselo"&&previews===2){
      await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"No lo mandes",event_id:"withdraw"}));
    }
    return route.fulfill({json:{preview:{patientName:"Ficha Ficticia",to}}});
   }
   if(delivery&&path==="/api/documentos/emitir"){
    issued++;document={...document,status:"emitido"};if(during)await interrupt();
    return route.fulfill({json:{document}});
   }
   if(delivery&&path==="/api/documentos/firma"){
    sent++;
    assert.deepEqual(body,{id:9,expectedTo:to,action:"correo"});
    return route.fulfill({json:{signature:{status:"pendiente",linkActive:true},mailed:{to}}});
   }
   if(path==="/api/documentos"){
    if(request.method()==="POST"){folios++;document={id:9,patientId:101,status:"borrador",createdAt:"2030-01-01T00:00:00Z",...body,title:"Receta",content:typeof body.content==="string"?body.content:JSON.stringify(body.content)};return route.fulfill({json:{ok:true,document}});}
    return route.fulfill({json:{documents:document?[document]:[]}});
   }
   if(path==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}}});
   return route.fulfill({json:{}});
  };
  const server=createServer(async(req,res)=>{
   for await(const chunk of req)void chunk;
   await handle({request:()=>({method:()=>req.method,url:()=>"http://localhost"+req.url,postData:()=>null}),
    fulfill:({json,body,contentType,status=200})=>{res.writeHead(status,{"Content-Type":contentType||"application/json"});res.end(body??JSON.stringify(json));}});
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));server.unref();
  const base="http://127.0.0.1:"+server.address().port;
  await page.route(/^https?:/i,route=>{
   const url=new URL(route.request().url());
   return url.origin===base&&url.pathname==="/api/audio-transcription"?route.continue():handle(route);
  });
  try{
   await page.goto(base+"/");
  // La página real envuelve fetch (app/page.tsx): sin eso, las herramientas que lo guardan no pueden llamarlo.
  if(chart)await page.evaluate(()=>{const original=window.fetch;window.fetch=async(...args)=>original(...args);});
  if(isRecipe||isReview||chart)await page.evaluate(pending=>{window.recipe=true;window.pendingEvolution=pending},!!says);
  await page.evaluate(noAck=>{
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
     if(e.event_id==="speakdent_call_resume")window.offered=true;
     if(e.type==="response.create"&&window.offered)window.resumeRequests=(window.resumeRequests||0)+1;
     if(e.type==="session.update")setTimeout(()=>c.emit(noAck?{type:"error",error:{message:"laboratorio"}}:{type:"session.updated",client_event_id:e.event_id}),50);
     if(e.item?.type==="function_call_output")window.receipt=JSON.parse(e.item.output);
    };return c}
    setRemoteDescription(){this.ontrack?.({streams:[testRemote],track:testRemote.getAudioTracks()[0]});mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true}
   };
  },!!noAck);
   await page.addScriptTag({content:app.text});
   if(resume&&process.env.RESUME_CSS)await page.addStyleTag({path:process.env.RESUME_CSS});
   await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
   await page.waitForFunction(()=>window.live);
   const voice=async(ms,text)=>{
    await page.evaluate(()=>{voiceGain.gain.value=.15});await page.waitForTimeout(ms);
    // «|» separa los trozos en que llega una misma frase.
    for(const delta of text?text.split("|"):[]){await page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta,event_id:"d"+delta,start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300}),delta);if(delta!==text)await page.waitForTimeout(120);}
    await page.waitForTimeout(150);await page.evaluate(()=>{voiceGain.gain.value=0});
   };
   await page.waitForTimeout(500);
   if(resume){
    await page.evaluate(()=>{
     sessionStorage.setItem("speakdent-niza-audio-interruption-v1",JSON.stringify({hiddenAt:null,interruptedAt:Date.now()-5000,resumedAt:null}));
     dispatchEvent(new Event("pageshow"));
    });
    await page.waitForFunction(()=>window.offered,null,{timeout:5000});
    assert.equal(await page.evaluate(()=>window.resumeRequests),1,"pide una sola respuesta de voz al volver");
    const engine=async(id,name="select_engine",args={engine:"gestion"})=>{
     await page.evaluate(({id,name,args})=>{
      window.receipt=null;
      mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
      mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item:{type:"function_call",call_id:id,name,arguments:JSON.stringify(args)}}});
      mock.emit({type:"response.event",event:{type:"response.completed",response:{id}}});
     },{id,name,args});
     await page.waitForFunction(()=>!!window.receipt,null,{timeout:9000});
     return page.evaluate(()=>window.receipt);
    };
    const partial=delta=>page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta}),delta);
    if(["trozos","orden","escritura","no por trozos","sin palabras"].includes(resume)){
     // GPT-Live 1.2 no entrega el cierre: aquí solo llegan trozos.
     const card=page.getByTestId("niza-call-resume"),[tool,args]=reminder;
     if(resume==="trozos"){
      await partial("Sí,");await partial(" retomemos");
      await card.waitFor({state:"hidden",timeout:3000});
      assert.equal((await engine("chunks")).loaded,true);
     }else if(resume==="orden"){
      await partial("Recuérdame la prueba");
      const result=await engine("order",tool,args);
      assert.equal(reminders,1,JSON.stringify(result));assert.equal(await card.count(),0);
     }else if(resume==="escritura"){
      await partial("Sí");
      const result=await engine("write",tool,args);
      assert.equal(result.blocked,true);assert.match(result.message,/ya se retomó/);
      assert.equal(reminders,0,"un «sí» no repite una escritura");assert.equal(await card.count(),0);
     }else if(resume==="no por trozos"){
      await partial("No, gracias");
      await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().waitFor({timeout:6000});
      assert.equal(reminders,0);
     }else{
      assert.equal((await engine("silent",tool,args)).blocked,true);
      assert.equal(reminders,0);assert.ok(await card.isVisible());
     }
     assert.deepEqual(errors,[]);console.log("OK",profile,name);return;
    }
    assert.equal((await engine("early")).blocked,true);
    const prompt=page.getByTestId("niza-call-resume");
    assert.equal(await prompt.isVisible(),true,"debe explicar la pausa");
    assert.equal(await page.getByTestId("niza-registration").count(),0);
    if(process.env.RESUME_SHOTS && resume==="ambigua")await page.screenshot({path:process.env.RESUME_SHOTS+"/"+profile+".png"});
    assert.equal(await prompt.getByRole("button").count(),0);
    if(resume==="ambigua"){
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.completed",transcript:"Sí, espera"}));
     assert.equal((await engine("uncertain")).blocked,true);
     assert.ok(await prompt.isVisible());
    }
    await page.evaluate(r=>mock.emit({type:"session.input_transcript."+(r==="done"?"done":"completed"),transcript:r==="negativa"?"No, no retomemos":"Sí, retomemos"}),resume);
    await prompt.waitFor({state:"hidden",timeout:3000});
    if(resume!=="negativa"){
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Consulta mis recordatorios"}));
     const result=await engine("fresh");
     assert.equal(result.loaded,true,JSON.stringify(result));
    }else await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().waitFor({timeout:4000});
    assert.equal(reminders,0);assert.deepEqual(errors,[]);
    console.log("OK",profile,name);return;
   }
   if(erasing||rest!==undefined){
    const send=(id,data)=>page.evaluate(({id,tool,data})=>{
     window.receipt=null;
     mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item:{type:"function_call",call_id:id,name:tool,arguments:JSON.stringify(data)}}});
    },{id,tool:toolName,data});
    const receipt=async()=>{await page.waitForFunction(()=>!!window.receipt,null,{timeout:12000});return page.evaluate(()=>window.receipt);};
    const say=delta=>page.evaluate(delta=>mock.emit({type:"session.input_transcript.delta",delta,start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+200}),delta);
    if(chart){
     // En el teléfono la ficha se identifica antes de marcar, igual que en la consulta.
     await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Busca a Ficha Ficticia"}));
     await page.evaluate(()=>{window.receipt=null;
      mock.emit({type:"response.event",event:{type:"response.created",response:{id:"find"}}});
      mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"find",item:{type:"function_call",call_id:"find",name:"find_patient",arguments:JSON.stringify({query:"Ficha Ficticia"})}}});
      mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"find"}}});
     });
     await receipt();await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"Listo"}));
    }
    if(!erasing){
     await say(order??"Recuérdame la prueba");await send("r1",args);
     if(rest){await page.waitForTimeout(300);await say(rest);}
     const result=await receipt();
     assert.equal(chart?marks:reminders,runs,JSON.stringify(result));
     if(chart)assert.equal(!!result.needsVoiceConfirmation,asks,JSON.stringify(result));
    }else{
     await say("Elimina ese recordatorio");await send("ask",args);
     const offer=await receipt();assert.ok(offer.needsVoiceConfirmation,JSON.stringify(offer));assert.equal(deleted,0);
     await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,start_ms:Math.round(performance.now())}),offer.question);
     await page.waitForTimeout(700);if(heard!=="-")await voice(400,heard);
     await send("reply",other?{id:8}:args);
     const result=await receipt();
     assert.equal(deleted,runs,JSON.stringify(result));
     if(runs){assert.ok(!result.needsVoiceConfirmation);await send("again",args);await receipt();assert.equal(deleted,1,"un permiso sirve una vez");}
    }
    assert.deepEqual(errors,[]);console.log("OK",profile,name);return;
   }
   if(delivery){
    const invoke=async(id,tool,data)=>{
      await page.evaluate(({id,tool,data})=>{
        window.receipt=null;
        mock.emit({type:"response.event",event:{type:"response.created",response:{id}}});
        mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:id,item:{type:"function_call",call_id:id,name:tool,arguments:JSON.stringify(data)}}});
        mock.emit({type:"response.event",event:{type:"response.completed",response:{id}}});
      },{id,tool,data});
      await page.waitForFunction(()=>!!window.receipt,null,{timeout:12000});
      return page.evaluate(()=>window.receipt);
    };
    await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Busca a Ficha Ficticia"}));
    await invoke("find","find_patient",{query:"Ficha Ficticia"});
    await page.evaluate(()=>mock.emit({type:"session.input_transcript.done",transcript:"Envía el consentimiento por correo"}));
    if(tail){
     await page.evaluate(()=>{
      mock.emit({type:"session.output_transcript.delta",delta:"Listo",event_id:"t0"});
      mock.emit({type:"session.input_transcript.delta",delta:"Envía el consentimiento por correo",event_id:"t1"});
      mock.emit({type:"response.event",event:{type:"response.created",response:{id:"tail"}}});
      mock.emit({type:"session.output_transcript.delta",delta:"Ya",event_id:"t2"});
     });
     await page.evaluate(({tail,name,args})=>{
      window.receipt=null;
      mock.emit({type:"session.input_transcript.delta",delta:tail,event_id:"t3"});
      mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"tail",item:{type:"function_call",call_id:"tail",name,arguments:JSON.stringify(args)}}});
     },{tail,name:toolName,args});
     await page.waitForFunction(()=>!!window.receipt,null,{timeout:12000});
     const result=await page.evaluate(()=>window.receipt);
     assert.equal(Number(!!result.needsVoiceConfirmation),runs,JSON.stringify(result));
     assert.equal(sent,0);assert.deepEqual(errors,[]);console.log("OK",profile,name);return;
    }
    const offer=await invoke("ask",toolName,args);
    assert.ok(offer.needsVoiceConfirmation&&offer.confirmationId,JSON.stringify(offer));
    assert.equal(sent,0);
    await page.evaluate(delta=>mock.emit({type:"session.output_transcript.delta",delta,start_ms:Math.round(performance.now())}),offer.question);
    await page.waitForTimeout(700);
    await voice(400,heard);
    const answer=omitId?args:{...args,confirmationId:offer.confirmationId};
    const result=await invoke("reply",toolName,answer);
    assert.equal(sent,runs,JSON.stringify(result));
    assert.equal(issued,issues);
    if(draft&&!runs)assert.match(result.message,/emitido, pero no se envió/);
    if(name.startsWith("consentimiento")&&heard==="Mándaselo")assert.equal(previews,2);
    if(heard==="Mánd"&&runs)assert.equal(uploads,1);
    if(runs){
      assert.equal(result.emailed,true);
      if(!omitId)await invoke("repeat",toolName,answer);
      assert.equal(sent,1);
    }
    assert.deepEqual(errors,[]);
    console.log("OK",profile,name,"envíos simulados",sent);
    return;
   }
   if(isRecipe){
    // La receta queda preparada con otra orden, ya terminada.
    await page.evaluate(()=>{
     mock.emit({type:"session.input_transcript.done",transcript:"Receta paracetamol 500, un comprimido cada 8 horas por 3 días vía oral"});
     mock.emit({type:"response.event",event:{type:"response.created",response:{id:"rx"}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"rx",item:{type:"function_call",call_id:"rx",name:"fill_clinical_document",arguments:JSON.stringify({kind:"receta",patientId:101,medications:[{nombre:"Paracetamol 500 mg",posologia:"1",unidad:"comprimido",cada:"8",cadaUnidad:"hora",duracion:"3",duracionUnidad:"día",via:"oral"}],skip:["instrucciones"]})}}});
     mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"rx"}}});
    });
    await page.waitForFunction(()=>!!window.receipt);
    const draft=await page.evaluate(()=>window.receipt);
    assert.ok(draft.ready&&draft.revision,"receta preparada: "+JSON.stringify(draft).slice(0,500));
    args={...args,expectedRevision:draft.revision};
    await page.evaluate(()=>{window.receipt=undefined;mock.emit({type:"session.output_transcript.delta",delta:"¿La guardo?",event_id:"oq",start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300});});
    await page.waitForTimeout(900);
   }
   if(isReview){
    if(profile!=="PC"){
     await page.evaluate(()=>{
      mock.emit({type:"session.input_transcript.done",transcript:"Evoluciona a Ficha Ficticia"});
      mock.emit({type:"response.event",event:{type:"response.created",response:{id:"rf"}}});
      mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"rf",item:{type:"function_call",call_id:"rf",name:"find_patient",arguments:JSON.stringify({fullName:"Ficha Ficticia"})}}});
      mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"rf"}}});
     });
     await page.waitForFunction(()=>!!window.receipt);await page.evaluate(()=>{window.receipt=undefined});
    }
    await page.evaluate(()=>{
     mock.emit({type:"session.input_transcript.done",transcript:"Revisa la evolución"});
     mock.emit({type:"response.event",event:{type:"response.created",response:{id:"rv"}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"rv",item:{type:"function_call",call_id:"rv",name:"get_clinical_review_plan",arguments:JSON.stringify({patientId:101,reviewId:"fixture"})}}});
     mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"rv"}}});
    });
    await page.waitForFunction(()=>!!window.receipt);
    const offer=(await page.evaluate(()=>window.receipt)).saveOffer;assert.ok(offer?.confirmationId,"propuesta con pregunta");
    if(toolName==="save_clinical_review")args={...args,confirmationId:offer.confirmationId};
    await page.evaluate(delta=>{window.receipt=undefined;mock.emit({type:"session.output_transcript.delta",delta,event_id:"oq",start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300});},offer.question);
    await page.waitForTimeout(900);
   }
   await voice(400,heard);
   const deadline=Date.now()+6000;while(!uploads&&Date.now()<deadline)await page.waitForTimeout(25);
   assert.equal(uploads,1,"la frase se completó con el respaldo");
   await page.waitForTimeout(400);
   if(after!==undefined){
    // Niza contesta y luego se oye otra voz: la frase recuperada ya no vale.
    await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"¿Algo más?",event_id:"o1",start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+300}));
    await page.waitForTimeout(500);await voice(400,after);await page.waitForTimeout(200);
   }
   if(noAck){
    await page.evaluate(()=>{
     mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r0"}}});
     mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r0",item:{type:"function_call",call_id:"c0",name:"select_engine",arguments:'{"engine":"gestion"}'}}});
     mock.emit({type:"response.event",event:{type:"response.completed",response:{id:"r0"}}});
    });
    await page.waitForFunction(()=>window.receipt?.loaded===false,null,{timeout:35000});
    await page.evaluate(()=>{window.receipt=undefined});
   }
   const call=(id,args)=>page.evaluate(({name,args,id})=>{
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r1",item:{type:"function_call",call_id:id,name,arguments:JSON.stringify(args)}}});
   },{name:toolName,args,id});
   await page.evaluate(()=>mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r1"}}}));
   if(late){
    await page.evaluate(()=>mock.emit({type:"session.output_transcript.delta",delta:"Listo",event_id:"o9",start_ms:Math.round(performance.now()),end_ms:Math.round(performance.now())+200}));
    if(queued){await call("c0",{...args,text:"Primera tarea ficticia"});await call("c1",args);await voice(200,late);await page.waitForTimeout(2600);}
    else{
     if(again){await call("c0",args);await page.waitForFunction(()=>!!window.receipt);await page.evaluate(()=>{window.receipt=undefined});}
     await voice(200,late);
     if(again===true)await page.evaluate(()=>mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r2"}}}));
     await (again===true?page.evaluate(({name,args})=>mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r2",item:{type:"function_call",call_id:"c1",name,arguments:JSON.stringify(args)}}}),{name:toolName,args}):call("c1",args));
    }
   }else await call("c1",args);
   await page.waitForFunction(()=>!!window.receipt);
   const result=await page.evaluate(()=>window.receipt),count=toolName==="show_app"?Number(result.shown===true&&result.changed===true):isRecipe?folios:isReview?await page.evaluate(()=>window.saved):toolName==="create_reminder"?reminders:await page.evaluate(()=>window.intakes.length);
   assert.deepEqual(errors,[]);
   const ok=count===runs&&(!says||says.test(JSON.stringify(result)));if(!ok)failed++;
   console.log(ok?"OK":"FALLA",profile,"/",name,"/ ejecuciones simuladas",count,ok?"":JSON.stringify(result).slice(0,300));
  }catch(error){failed++;console.log("FALLA",profile,"/",name,"/",String(error).slice(0,300));}
  finally{await page.close();server.close();}
 }));
 assert.equal(failed,0,failed+" casos fallidos");
}finally{await browser.close();}
