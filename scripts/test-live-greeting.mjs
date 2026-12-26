// Prueba real, aislada y pagada: dos sesiones cortas con el micrófono en silencio. Sin datos de pacientes.
// Comprueba que Niza saluda sin que le hablen (sin wake_policy) y lo compara con la espera de voz (wake_policy speech).
import {createServer} from "node:http";
import {closeLiveSideband} from "../lib/live-sideband.ts";
import {greetingInstructions,liveWakePolicy} from "../lib/live-greeting.ts";
const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.error("NOT EXECUTED: OPENAI_LIVE_TEST_API_KEY is not available in this runner.");process.exit(2);}
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const model=process.env.LIVE_TEST_MODEL||"gpt-live-1.2";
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
async function run(browser,label,policy){
 const page=await browser.newPage();let sessionId="";
 try{
  await page.goto("http://127.0.0.1:"+server.address().port);
  const sdp=await page.evaluate(async()=>{
   const audio=new AudioContext();await audio.resume();
   const mic=audio.createMediaStreamDestination();
   const silent=audio.createConstantSource();silent.offset.value=0;silent.connect(mic);silent.start();
   const peer=new RTCPeerConnection();peer.addTrack(mic.stream.getAudioTracks()[0],mic.stream);
   const channel=peer.createDataChannel("oai-events");
   const x=window.x={peer,channel,startedAt:0,textAt:0,soundAt:0,text:"",types:[]};
   peer.ontrack=e=>{const el=new Audio();el.srcObject=e.streams[0];void el.play();x.el=el;};
   channel.onmessage=e=>{const m=JSON.parse(e.data);if(!x.types.includes(m.type))x.types.push(m.type);
    if(m.type==="session.started"){x.startedAt=performance.now();channel.send(JSON.stringify({type:"session.instructions.append",event_id:"speakdent_greeting",delegation_id:null,content:window.greeting}));}
    if(m.type==="session.output_transcript.delta"){x.textAt||=performance.now();x.text+=m.delta;}};
   setInterval(async()=>{if(x.soundAt)return;(await peer.getStats()).forEach(r=>{if(r.type==="inbound-rtp"&&r.kind==="audio"&&r.totalAudioEnergy>0.0005)x.soundAt||=performance.now();});},100);
   await peer.setLocalDescription(await peer.createOffer());return peer.localDescription.sdp;
  });
  await page.evaluate(g=>{window.greeting=g;},"Habla ahora, sin esperar a que el profesional hable. "+greetingInstructions("Prueba",1));
  const response=await fetch("https://api.openai.com/v1/live/sessions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
   body:JSON.stringify({session:{model,store:false,instructions:"Eres Niza. Habla en español neutro.",audio:{output:{voice:"marin"}},delegation:{type:"client"},...policy},transport:{type:"webrtc",sdp}}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error("create HTTP "+response.status);
  const body=await response.json();sessionId=body.session.id;
  await page.evaluate(sdp=>window.x.peer.setRemoteDescription({type:"answer",sdp}),body.transport.sdp);
  await page.waitForFunction(()=>window.x.startedAt>0,{},{timeout:20000});
  await page.waitForTimeout(8000);
  const row=await page.evaluate(()=>{const x=window.x,ms=t=>t?Math.round(t-x.startedAt):null;return {soundMs:ms(x.soundAt),textMs:ms(x.textAt),text:x.text,types:x.types};});
  console.log("GREETING "+JSON.stringify({label,model,...row}));
  return row;
 }finally{
  if(sessionId){const f=await closeLiveSideband(sessionId,key,sidebandFetch,10000);console.log(f?"USAGE "+label+" "+JSON.stringify(f.usage):"CLEANUP unconfirmed "+label);}
  await page.close();
 }
}
const browser=await chromium.launch({headless:true,args:["--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
try{
 await run(browser,"espera-voz",liveWakePolicy(true));
 const now=await run(browser,"activa",liveWakePolicy(false));
 if(now.soundMs===null){console.error("FAIL: sin saludo audible con el micrófono en silencio.");process.exitCode=1;}
}finally{await browser.close();server.close();}
