// Panel y audio reales en Chromium. Canal y contadores WebRTC de laboratorio. Sin servidor externo, órdenes, fichas ni grabación.
// Requiere playwright-core y Chromium. Un tono de medida comprueba el reproductor y el halo.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium,webkit}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Inicio'}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",
 define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:JSON.stringify(new Date().toISOString())},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const profile=process.env.PROFILE||"";
const ios=profile==="iphone";
const browser=ios?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",
 args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
try{
 const page=await browser.newPage({userAgent:ios?"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1":"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",viewport:{width:390,height:850},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(14000);
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'}));
 await page.goto("http://localhost/");
 await page.evaluate(profile=>{
   window.greetings=0;window.early=false;
   document.addEventListener("click",()=>{
     const ctx=window.sourceContext=new AudioContext();void ctx.resume();
     const mic=ctx.createMediaStreamDestination();
     const devices=navigator.mediaDevices||{};
     Object.defineProperty(devices,"getUserMedia",{value:async()=>mic.stream,configurable:true});
     Object.defineProperty(navigator,"mediaDevices",{value:devices,configurable:true});
   },{once:true,capture:true});
   // Reproducir la secuencia breve del reporte. La señal original no quedó registrada.
   window.RTCPeerConnection=class extends EventTarget{
     iceGatheringState="complete";
     connectionState="connected";
     addTransceiver(){return {sender:{track:null,async replaceTrack(track){this.track=track;}}};}
     close(){}
     createOffer(){return {sdp:"v=0"};}
     setLocalDescription(d){this.localDescription=d;}
     createDataChannel(){
       const dc=this.dc=new EventTarget();
       dc.readyState="open";dc.close=()=>{};dc.send=raw=>{
         const e=JSON.parse(raw);
         if(e.event_id==="speakdent_greeting_recovery"){
           window.backups=(window.backups||0)+1;
           if(profile==="android-1808"||profile==="android-silent"){window.recoverAt??=performance.now()-window.greetAt;window.recoverText??=e.content;window.signal();}
           return;
         }
         if(e.event_id!=="speakdent_greeting")return;
         window.greetings++;window.greetAt=performance.now();
         const a=document.querySelector("audio");
         if(!a?.srcObject||a.paused)window.early=true;
         if(!profile.startsWith("android-1808")&&profile!=="android-stalled"&&profile!=="android-silent")window.signal();
       };
       return dc;
     }
     async getStats(){
       const elapsed=performance.now()/1000;
       if(profile==="android-stalled"){
         const a=document.querySelector("audio");
         if(a&&!window.watched){window.watched=true;
           const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"srcObject");
           Object.defineProperty(a,"srcObject",{configurable:true,get(){return d.get.call(this);},set(v){if(v===null){window.rebindAt??=performance.now()-window.greetAt;}d.set.call(this,v);if(v&&window.rebindAt)window.signal();}});}
         return [{type:"inbound-rtp",kind:"audio",totalSamplesDuration:window.rebindAt?elapsed:0.2,totalAudioEnergy:window.signalAt?0.01*(elapsed-window.signalAt):0,packetsReceived:Math.floor(50*elapsed)}];
       }
       return [{type:"inbound-rtp",kind:"audio",totalSamplesDuration:elapsed,
         totalAudioEnergy:window.signalAt?0.01*(elapsed-window.signalAt):0,packetsReceived:Math.floor(50*elapsed)}];
     }
     async setRemoteDescription(){
       const ctx=window.meter=window.sourceContext;
       await ctx.resume();
       const output=ctx.createMediaStreamDestination(),tone=ctx.createOscillator(),level=ctx.createGain();
       level.gain.value=0;tone.connect(level).connect(output);tone.start();
       window.signal=()=>{level.gain.value=0.18;window.signalAt=performance.now()/1000;};
       const attach=()=>this.ontrack({streams:[output.stream],track:output.stream.getAudioTracks()[0]});
       this.dc.dispatchEvent(new Event("open"));
       const emit=type=>this.dc.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({type})}));
       if(profile){
         if(profile.startsWith("android-1808")){
           // Registro 18:08:17.970, solicitud +2 ms, salida +1358, entrada +6749,
           // halo +8013. Falta el contenido acústico. No se reconstruyen palabras.
           attach();await new Promise(r=>setTimeout(r,150));
           setTimeout(()=>emit("session.output_transcript.delta"),1358);
           setTimeout(()=>emit("session.input_transcript.delta"),6749);
           setTimeout(()=>window.signal(),8013);
           if(profile.endsWith("user"))setTimeout(()=>emit("input_audio_buffer.speech_started"),1600);
           if(profile.endsWith("signal"))setTimeout(()=>window.signal(),1600);
         }
         if(profile==="android-first"||profile==="android-stalled"||profile==="android-silent"||profile==="iphone"){
           attach();await new Promise(r=>setTimeout(r,150));
         }
         emit("session.started");
         if(profile==="android-silent")for(let at=500;at<2300;at+=200)setTimeout(()=>emit("session.output_transcript.delta"),at);
         if(profile==="android-user")emit("input_audio_buffer.speech_started");
         if(profile==="android"||profile==="android-user")setTimeout(attach,180);
         return;
       }
       attach();emit("session.started");emit("output_audio_buffer.started");
       setTimeout(()=>emit("output_audio_buffer.stopped"),200);
     }
   };
   window.starts=0;window.writes=0;window.stages=[];
   window.fetch=async(url,opts={})=>{
     const path=new URL(url,location.href).pathname;
     if(path==="/api/live/operations"){
       const rows=JSON.parse(opts.body);
       for(const row of rows)if(row.tool==="audio_route_check")for(const p of row.points)window.stages.push(p.stage);
       return Response.json({recorded:true,receipts:rows.map(({id,result})=>({id,result}))});
     }
     if(path==="/api/live/action")window.writes++;
     if(path!=="/api/live/session")return Response.json({});
     window.starts++;
     const body=JSON.parse(opts.body);
     window.seeded=!profile||!body.greetOnPlayback;
     return Response.json({sessionId:"loopback",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:window.seeded,greeting:"Saluda ahora",engines:null});
   };
 },profile);
 await page.addScriptTag({content:app.text});
 try{
   await page.getByTestId("niza-launcher-start").click();
   if(profile){
     await page.waitForFunction(()=>window.starts===1&&document.querySelector("audio")?.srcObject);
     await page.waitForTimeout(profile.startsWith("android-1808")?4300:profile==="android-stalled"||profile==="android-silent"?2600:550);
     if(profile.startsWith("android-1808")){
       const observation=await page.evaluate(()=>({backups:window.backups||0,stages}));
       console.log(profile,observation);
       assert.equal(observation.backups,profile==="android-1808"?1:0);
       if(profile==="android-1808")assert.ok(observation.stages.includes("audio_halo_signal"));
     }
     const state=await page.evaluate(()=>{
       const a=document.querySelector("audio");
       a.dispatchEvent(new Event("playing"));
       return {starts,writes,seeded,early,greetings,playing:!a.paused};
     });
     console.log(profile,state);
     if(profile==="android-silent"){const [at,text]=await page.evaluate(()=>[window.recoverAt,window.recoverText]);console.log("nuevo saludo",Math.round(at));assert.ok(at<2300);assert.match(text,/desde el principio/);}
     if(profile==="android-stalled"){const at=await page.evaluate(()=>window.rebindAt);console.log("reconexión",Math.round(at));assert.ok(at<2000);}
     assert.equal(state.seeded,false);assert.equal(state.early,false);
     assert.equal(state.greetings,profile==="android-user"?0:1);
     assert.equal(state.starts,1);assert.equal(state.writes,0);assert.equal(state.playing,true);
     if(profile!=="android-user"&&profile!=="android-1808-user")await page.waitForFunction(()=>document.querySelector("[data-testid=niza-launcher-start]")?.innerText.includes("Hablando"));
     assert.deepEqual(errors,[]);
   }else{
   await page.waitForFunction(()=>window.stages.includes("audio_output_rebind"));
   assert.equal(await page.evaluate(()=>window.stages.includes("audio_halo_signal")),false);
   await page.evaluate(()=>window.signal());
   await page.waitForFunction(()=>window.stages.includes("audio_output_recovered")&&window.stages.includes("audio_halo_signal")&&window.stages.includes("audio_output_signal"));
   await page.waitForFunction(()=>{
     const canvas=document.querySelector("canvas[data-testid=niza-voice-halo]");
     const a=document.querySelector("audio");
     return a&&!a.paused&&!a.muted&&a.currentTime>0&&canvas&&canvas.getContext("2d").getImageData(120,25,1,1).data[3]>0;
   });
   // Con la fuente aún activa, interrumpir solo la pista remota.
   // El panel debe rehabilitarla y volver a dibujar el halo por sí mismo.
   await page.evaluate(()=>{
     const a=document.querySelector("audio");
     window.originalTrack=a.srcObject.getAudioTracks()[0];
     window.originalTrack.enabled=false;
   });
   await page.waitForFunction(()=>!document.querySelector("[data-testid=niza-launcher-start]").innerText.includes("Hablando"));
   await page.waitForFunction(()=>window.originalTrack.enabled&&document.querySelector("[data-testid=niza-launcher-start]").innerText.includes("Hablando"));
   const result=await page.evaluate(()=>({starts,writes,stages}));
   assert.equal(result.starts,1);assert.equal(result.writes,0);assert.deepEqual(errors,[]);
   console.log(result);
   }
 }catch(error){
   console.log(await page.evaluate(()=>({starts,stages,status:document.body.innerText.slice(0,350)})),errors);
   throw error;
 }
}finally{await browser.close();}
