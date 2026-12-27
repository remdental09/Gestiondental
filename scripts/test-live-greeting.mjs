// Prueba real, aislada y pagada: sesiones cortas en las que nadie habla. Sin datos de pacientes.
// Usa las instrucciones y herramientas de producción (extraídas de la ruta de sesión) y mide si el saludo se OYE,
// no solo si se transcribe, con distintas entradas de micrófono: silencio, ruido de sala y sin paquetes.
import {createRequire} from "node:module";
import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {createServer} from "node:http";
import {closeLiveSideband} from "../lib/live-sideband.ts";
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.error("NOT EXECUTED: OPENAI_LIVE_TEST_API_KEY is not available in this runner.");process.exit(2);}
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const model=process.env.LIVE_TEST_MODEL||"gpt-live-1.2";
async function production(){
 const {build}=createRequire(import.meta.url)(process.env.LIVE_TEST_ESBUILD||"esbuild");
 const src=readFileSync("app/api/live/session/route.ts","utf8");
 const from=src.indexOf("const LIVE_INSTRUCTIONS"),to=src.indexOf('].join(" ");',from)+12;
 const contents=src.slice(0,src.indexOf("export const runtime"))+src.slice(from,to)+
  "\nexport {LIVE_INSTRUCTIONS,baseNizaInstructions,clinicalFunctions,engineTools,selectEngineFunction,liveIntelligence,speakerFrom,speakerInstruction,greetingInstructions,resumeGreeting};";
 const {outputFiles:[file]}=await build({stdin:{contents,loader:"ts",resolveDir:process.cwd()},bundle:true,write:false,format:"esm",platform:"node",
  plugins:[{name:"stubs",setup(b){for(const [filter,ns,body] of [[/^cloudflare:/,"cf","export const env={};export const waitUntil=()=>{}"],[/wasm(\?.*)?$/,"wasm","export default ''"]]){
   b.onResolve({filter},()=>({path:ns,namespace:ns}));b.onLoad({filter:/.*/,namespace:ns},()=>({contents:body}));}}}]});
 const path=mkdtempSync(tmpdir()+"/greeting-")+"/m.mjs";writeFileSync(path,file.text);
 const m=await import(path);
 const who=m.speakerInstruction(m.speakerFrom(null,"Prueba Uno","titular","Clínica"));
 const tools=m.engineTools([...await m.clinicalFunctions("prueba",{vademecum:false}),m.selectEngineFunction],"directo");
 const now="Habla ahora, sin esperar a que el profesional hable. ";
 return {instructions:m.LIVE_INSTRUCTIONS+who,intel:m.liveIntelligence({}),tools,
  delegation:m.baseNizaInstructions("directo",{vademecum:false,engines:true,mode:"manos"},"hoy")+who,
  greet:now+m.greetingInstructions("Prueba Uno",1),resume:now+m.resumeGreeting("Prueba Uno")+" Si hay una tarea pendiente, ofrece retomarla y espera confirmación antes de actuar."};
}
const RETRY=readFileSync("components/gpt-live-panel.tsx","utf8").match(/speakdent_greeting_recovery",\s*delegation_id:null,content:"([^"]+)"/)?.[1]??"";
// Pide empezar otra vez, para cuando la voz se generó y en el teléfono no se oyó.
const RESTART="El profesional no oyó nada de tu saludo: se perdió en el teléfono. Dilo de nuevo ahora, completo, desde el principio y en voz alta. No uses herramientas ni repitas tareas.";
const prod=await production();
const server=createServer((_,res)=>{res.setHeader("Content-Type","text/html");res.end("<html></html>");});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const sidebandFetch=(url,init)=>new Promise(resolve=>{
 const ws=new WebSocket(url.replace(/^https:/,"wss:"),{headers:{Authorization:init.headers.Authorization},handshakeTimeout:5000,followRedirects:false});
 const queued=[],listeners=new Map();let accepted=false;
 const emit=(type,event)=>accepted?listeners.get(type)?.(event):queued.push([type,event]);
 ws.on("message",d=>emit("message",{data:d.toString()}));ws.on("close",()=>emit("close",{}));ws.on("error",()=>{emit("error",{});resolve({status:503});});
 ws.once("open",()=>resolve({status:101,webSocket:{addEventListener:(t,l)=>listeners.set(t,l),
  accept(){accepted=true;for(const [t,e] of queued.splice(0))listeners.get(t)?.(e);},send:raw=>ws.send(raw),close:()=>ws.close()}}));
});
// retry: {from:"inicio"|"fin",ms,text}: cuánto después del primer o del último texto se vuelve a pedir.
async function run(browser,{label,mic,say,wake,retry}){
 const page=await browser.newPage();let sessionId="";
 try{
  await page.goto("http://127.0.0.1:"+server.address().port);
  const sdp=await page.evaluate(async kind=>{
   const audio=new AudioContext();await audio.resume();
   const mic=audio.createMediaStreamDestination();
   const silent=audio.createConstantSource();silent.offset.value=0;silent.connect(mic);silent.start();
   if(kind==="ruido"){
    const buffer=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate),data=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*0.02;
    const noise=audio.createBufferSource();noise.buffer=buffer;noise.loop=true;noise.connect(mic);noise.start();
   }
   const peer=new RTCPeerConnection();
   const {sender}=peer.addTransceiver("audio",{direction:"sendrecv"});
   // «se-corta»: el micrófono deja de entregar al conectar y vuelve a los 6 s, como cuando el teléfono cambia de ruta de audio.
   window.micCut=async()=>{if(kind!=="se-corta")return;await new Promise(r=>setTimeout(r,500));await sender.replaceTrack(null);
    await new Promise(r=>setTimeout(r,5500));await sender.replaceTrack(mic.stream.getAudioTracks()[0]);};
   if(kind!=="sin-paquetes")await sender.replaceTrack(mic.stream.getAudioTracks()[0]);
   const channel=peer.createDataChannel("oai-events");
   const x=window.x={peer,channel,startedAt:0,textAt:0,soundAt:0,text:"",types:[],curve:[]};
   peer.ontrack=e=>{const el=new Audio();el.srcObject=e.streams[0];void el.play();x.el=el;
    // «eco»: el parlante se cuela en el micrófono.
    if(kind==="eco"){const back=audio.createMediaStreamSource(e.streams[0]),g=audio.createGain();g.gain.value=0.5;back.connect(g);g.connect(mic);}};
   channel.onmessage=e=>{const m=JSON.parse(e.data);if(!x.types.includes(m.type))x.types.push(m.type);
    if(m.type==="session.started"){x.startedAt=performance.now();void window.micCut();channel.send(JSON.stringify({type:"session.instructions.append",event_id:"speakdent_greeting",delegation_id:null,content:window.greeting}));}
    if(m.type==="session.output_transcript.delta"){
     // Reproduce el reintento que llega cuando la voz ya empezó a generarse, antes del primer sonido.
     (x.deltas??=[]).push([Math.round(performance.now()-x.startedAt),m.delta]);
     const again=window.retry;
     if(again&&!x.retryAt&&(again.from==="fin"||!x.textAt)){clearTimeout(x.timer);x.timer=setTimeout(()=>{x.retryAt=performance.now();x.soundBeforeRetry=!!x.soundAt;channel.send(JSON.stringify({type:"session.instructions.append",event_id:"speakdent_greeting_recovery",delegation_id:null,content:again.text}));},again.ms);}
     x.textAt||=performance.now();x.text+=m.delta;}};
   setInterval(async()=>{if(x.soundAt)return;(await peer.getStats()).forEach(r=>{if(r.type==="inbound-rtp"&&r.kind==="audio"&&r.totalAudioEnergy>0.0005)x.soundAt||=performance.now();});},50);
   setInterval(async()=>{(await peer.getStats()).forEach(r=>{if(r.type==="inbound-rtp"&&r.kind==="audio"){x.curve.push(+(r.totalAudioEnergy-(x.last||0)).toFixed(3));x.last=r.totalAudioEnergy;}});},500);
   const offer=await peer.createOffer();
   // «dtx»: el códec omite paquetes mientras hay silencio.
   if(kind==="dtx")offer.sdp=offer.sdp.replace(/useinbandfec=1/g,"useinbandfec=1;usedtx=1");
   await peer.setLocalDescription(offer);return peer.localDescription.sdp;
  },mic);
  await page.evaluate(g=>{window.greeting=g;},prod[say]);
  await page.evaluate(value=>{window.retry=value;},retry??null);
  const response=await fetch("https://api.openai.com/v1/live/sessions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
   body:JSON.stringify({session:{model,store:false,instructions:prod.instructions,audio:{output:{voice:"marin"}},
    delegation:{type:"responses",responses:{model:prod.intel.model,parallel_tool_calls:false,...(prod.intel.reasoning?{reasoning:prod.intel.reasoning}:{}),instructions:prod.delegation,tools:prod.tools}},
    ...(wake?{wake_policy:{type:"speech"}}:{})},transport:{type:"webrtc",sdp}}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error("create HTTP "+response.status);
  const body=await response.json();sessionId=body.session.id;
  const answer=mic==="dtx"?body.transport.sdp.replace(/(a=fmtp:\d+ minptime=[^\r\n]*)/g,"$1;usedtx=1"):body.transport.sdp;
  await page.evaluate(sdp=>window.x.peer.setRemoteDescription({type:"answer",sdp}),answer);
  await page.waitForFunction(()=>window.x.startedAt>0,{},{timeout:20000});
  await page.waitForTimeout(9000);
  const row=await page.evaluate(async()=>{let sent=0;(await window.x.peer.getStats()).forEach(r=>{if(r.type==="outbound-rtp"&&r.kind==="audio")sent+=r.packetsSent;});const x=window.x,ms=t=>t?Math.round(t-x.startedAt):null;return {sent,soundMs:ms(x.soundAt),textMs:ms(x.textAt),retryMs:ms(x.retryAt||0),soundBeforeRetry:x.soundBeforeRetry,curve:x.curve,text:x.text,deltas:x.deltas};});
  console.log("GREETING "+JSON.stringify({label,...row}));
  return row;
 }catch(e){console.error("ABORT "+label+" "+String(e?.message).slice(0,80));return {sent,soundMs:null};
 }finally{
  if(sessionId){const f=await closeLiveSideband(sessionId,key,sidebandFetch,10000);console.log(f?"USAGE "+label+" "+JSON.stringify(f.usage):"CLEANUP unconfirmed "+label);}
  await page.close();
 }
}
const browser=await chromium.launch({headless:true,args:["--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
try{
 const cases=[];
 for(const [mic,say,from,ms,text] of [["silencio","resume","inicio",1000,RETRY],["silencio","resume","inicio",1000,RESTART],["ruido","greet","inicio",1000,RESTART],
  ["silencio","resume","fin",500,RETRY],["silencio","resume","fin",500,RESTART],["ruido","greet","fin",900,RESTART]])
  cases.push({label:[mic,say,from,"+"+ms,text===RETRY?"actual":"desde el principio"].join("/"),mic,say,retry:{from,ms,text},wake:true});
 const rows=await Promise.all(cases.map(c=>run(browser,c)));
 if(rows.some(r=>r.soundMs===null)){console.error("FAIL: hubo sesiones sin saludo audible.");process.exitCode=1;}
}finally{await browser.close();server.close();}
