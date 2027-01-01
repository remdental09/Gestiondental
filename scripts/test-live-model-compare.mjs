// Comparación acotada y real de GPT-Live 1.1 frente a 1.2. Sin pacientes reales, sin herramientas ni escrituras.
// Una sesión WebRTC por modelo (máximo 2), mismas instrucciones, misma voz, mismo audio sintético en español.
// Mide: tiempo de creación, tiempo hasta session.started, transcripción de entrada, tiempo hasta la primera
// respuesta y segundos facturables reportados por OpenAI. Nunca imprime claves, SDP ni IDs de sesión.
import {createServer} from "node:http";
import {readFileSync,writeFileSync} from "node:fs";
import {closeLiveSideband} from "../lib/live-sideband.ts";
import {phraseBank,transcriptAccuracy,summarizeComparison} from "../lib/live-model-compare.ts";

const key=process.env.OPENAI_LIVE_TEST_API_KEY;
if(!key){console.error("NOT EXECUTED: OPENAI_LIVE_TEST_API_KEY is not available in this runner.");process.exit(2);}
const dir=process.env.LIVE_COMPARE_WAV_DIR;
if(!dir){console.error("NOT EXECUTED: LIVE_COMPARE_WAV_DIR missing.");process.exit(2);}
const models=(process.env.LIVE_COMPARE_MODELS||"gpt-live-1.2,gpt-live-1.1").split(",").filter(m=>m==="gpt-live-1.1"||m==="gpt-live-1.2");
const clips=phraseBank(process.env.LIVE_COMPARE_BANK).map(p=>({...p,audio:readFileSync(dir+"/"+p.id+".wav").toString("base64")}));
const {chromium}=await import(process.env.LIVE_TEST_PLAYWRIGHT_MODULE);
const {default:WebSocket}=await import(process.env.LIVE_TEST_WS_MODULE);
const server=createServer((_,res)=>{res.setHeader("Content-Type","text/html");res.end("<html><title>SpeakDent model compare</title></html>");});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const sidebandFetch=async(url,init)=>{
 const ws=new WebSocket(url.replace(/^https:/,"wss:"),{headers:{Authorization:init.headers.Authorization},handshakeTimeout:5000,followRedirects:false});
 const queued=[],listeners=new Map();let accepted=false;
 const emit=(t,e)=>{if(accepted)listeners.get(t)?.(e);else queued.push([t,e]);};
 ws.on("message",d=>emit("message",{data:d.toString()}));ws.on("close",()=>emit("close",{}));ws.on("error",()=>emit("error",{}));
 return await new Promise(resolve=>{
  let settled=false;const finish=r=>{if(!settled){settled=true;clearTimeout(timer);resolve(r);}};
  const timer=setTimeout(()=>{ws.terminate();finish({status:503});},6000);
  ws.once("open",()=>finish({status:101,webSocket:{addEventListener(t,l){listeners.set(t,l);},accept(){accepted=true;for(const [t,e] of queued.splice(0))listeners.get(t)?.(e);},send(raw){ws.send(raw);},close(){ws.close();}}}));
  ws.once("unexpected-response",(_q,res)=>{res.resume();finish({status:res.statusCode});ws.terminate();});
  ws.once("error",()=>finish({status:503}));
 });
};
const safe=v=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,100}$/.test(v)?v:"";
const INSTRUCTIONS="Prueba técnica con datos ficticios. Eres una asistente odontológica que habla español neutro. A cada frase del profesional responde con UNA frase muy breve que repita lo que entendiste (pieza, material, fecha o valor). No inventes datos ni hagas preguntas largas.";

async function runModel(browser,model){
 const row={model,available:false,httpStatus:null,errorCode:"",createMs:null,startedMs:null,phrases:[],errors:0,usage:null};
 const page=await browser.newPage();
 let sessionId="",closed=false;
 try{
  await page.goto("http://127.0.0.1:"+server.address().port);
  const offer=await page.evaluate(async()=>{
   const audio=new AudioContext();await audio.resume();
   const destination=audio.createMediaStreamDestination();
   const silent=audio.createConstantSource();silent.offset.value=0;silent.connect(destination);silent.start();
   const peer=new RTCPeerConnection();
   peer.addTrack(destination.stream.getAudioTracks()[0],destination.stream);
   peer.addTransceiver("audio",{direction:"recvonly"});
   const channel=peer.createDataChannel("oai-events");
   const log=[];
   channel.addEventListener("message",e=>{try{const m=JSON.parse(e.data);if(log.length<2000)log.push({t:performance.now(),type:m.type,delta:typeof m.delta==="string"?m.delta:"",code:m.error?.code||""});}catch{}});
   window.cmp={audio,destination,peer,channel,log,
    async play(b64){const buf=await audio.decodeAudioData(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer);const src=audio.createBufferSource();src.buffer=buf;const samples=buf.getChannelData(0);let peak=0;for(const s of samples)peak=Math.max(peak,Math.abs(s));const g=audio.createGain();g.gain.value=Math.min(4,0.85/Math.max(peak,0.01));src.connect(g);g.connect(destination);const t0=performance.now();src.start();await new Promise(r=>src.onended=r);return {start:t0,end:performance.now()};}};
   await peer.setLocalDescription(await peer.createOffer());
   return peer.localDescription.sdp;
  });
  const t0=performance.now();
  const response=await fetch("https://api.openai.com/v1/live/sessions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
   body:JSON.stringify({session:{model,store:false,instructions:INSTRUCTIONS,audio:{output:{voice:"marin"}},delegation:{type:"client"},wake_policy:{type:"speech"},client:{data_channel:{allowed_server_events:"all"}}},transport:{type:"webrtc",sdp:offer}}),
   signal:AbortSignal.timeout(20000)});
  row.createMs=Math.round(performance.now()-t0);row.httpStatus=response.status;
  if(!response.ok){const d=await response.json().catch(()=>null);row.errorCode=safe(d?.error?.code)||safe(d?.error?.type);console.log("COMPARE_CREATE_FAILED "+JSON.stringify({model,status:response.status,code:row.errorCode,param:safe(d?.error?.param)}));return row;}
  const body=await response.json();sessionId=body.session?.id||"";
  await page.evaluate(sdp=>window.cmp.peer.setRemoteDescription({type:"answer",sdp}),body.transport?.sdp);
  const s0=performance.now();
  await page.waitForFunction(()=>window.cmp.channel.readyState==="open"&&window.cmp.log.some(e=>e.type==="session.started"),{},{timeout:20000});
  row.startedMs=Math.round(performance.now()-s0);row.available=true;
  await new Promise(r=>setTimeout(r,1500));
  for(const clip of clips){
   const from=await page.evaluate(()=>window.cmp.log.length);
   const played=await page.evaluate(b64=>window.cmp.play(b64),clip.audio);
   // Espera la respuesta: primera salida y luego 2 s sin deltas de salida (máximo 15 s).
   const result=await page.evaluate(async({from,end})=>{
    const deadline=performance.now()+15000;let lastOut=0;
    while(performance.now()<deadline){
     const slice=window.cmp.log.slice(from);const outs=slice.filter(e=>e.type==="session.output_transcript.delta");
     if(outs.length){lastOut=outs[outs.length-1].t;if(performance.now()-lastOut>2000)break;}
     await new Promise(r=>setTimeout(r,100));
    }
    const slice=window.cmp.log.slice(from);
    const input=slice.filter(e=>e.type==="session.input_transcript.delta").map(e=>e.delta).join("");
    const firstIn=slice.find(e=>e.type==="session.input_transcript.delta");
    const firstOut=slice.find(e=>e.type==="session.output_transcript.delta");
    const output=slice.filter(e=>e.type==="session.output_transcript.delta").map(e=>e.delta).join("");
    return {input,output,firstInputMs:firstIn?Math.round(firstIn.t-end):null,firstReplyMs:firstOut?Math.round(firstOut.t-end):null,errors:slice.filter(e=>e.type==="error").map(e=>e.code)};
   },{from,end:played.end});
   const phrase={id:clip.id,accuracy:transcriptAccuracy(clip.text,result.input),firstInputMs:result.firstInputMs,firstReplyMs:result.firstReplyMs,input:result.input.slice(0,200),reply:result.output.slice(0,200),errors:result.errors};
   row.errors+=result.errors.length;row.phrases.push(phrase);
   console.log("COMPARE_PHRASE "+JSON.stringify({model,...phrase}));
  }
  const final=await closeLiveSideband(sessionId,key,sidebandFetch,15000);
  if(final){closed=true;row.usage=final.usage;}
  return row;
 }catch(e){
  console.error("COMPARE_ABORT model="+model+" kind="+(e?.name==="TimeoutError"?"timeout":"transport"));
  row.errors++;return row;
 }finally{
  if(sessionId&&!closed){const f=await closeLiveSideband(sessionId,key,sidebandFetch,8000);if(f)row.usage=f.usage;else console.error("CLEANUP unconfirmed for "+model);}
  try{await page.evaluate(()=>{try{window.cmp.channel.send(JSON.stringify({type:"session.close"}));}catch{}window.cmp.peer.close();});}catch{}
  await page.close().catch(()=>{});
 }
}

let browser;const rows=[];
try{
 browser=await chromium.launch({headless:true,args:["--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
 for(const model of models)rows.push(await runModel(browser,model));
}finally{
 await browser?.close();await new Promise(r=>server.close(r));
 const summary=summarizeComparison(rows);
 console.log("COMPARE_SUMMARY "+JSON.stringify(summary));
 if(process.env.LIVE_EVAL_REPORT)writeFileSync(process.env.LIVE_EVAL_REPORT,JSON.stringify({rows,summary},null,2));
 if(!rows.some(r=>r.available))process.exitCode=1;
}
