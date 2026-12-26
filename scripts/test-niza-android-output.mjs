// Panel y audio reales en Chromium. Canal y contadores WebRTC de laboratorio. Sin servidor externo, órdenes, fichas ni grabación.
// Requiere playwright-core y Chromium. Un tono de medida comprueba el reproductor y el halo.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel floating recordsReady screen={{section:'Inicio'}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",
 define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:JSON.stringify(new Date().toISOString())},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",
 args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
try{
 const page=await browser.newPage({userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",viewport:{width:390,height:850},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(14000);
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'}));
 await page.goto("http://localhost/");
 await page.evaluate(()=>{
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
       dc.readyState="open";dc.close=()=>{};dc.send=()=>{};
       return dc;
     }
     async getStats(){
       const elapsed=performance.now()/1000;
       return [{type:"inbound-rtp",kind:"audio",totalSamplesDuration:elapsed,
         totalAudioEnergy:window.signalAt?0.01*(elapsed-window.signalAt):0,packetsReceived:Math.floor(50*elapsed)}];
     }
     async setRemoteDescription(){
       const ctx=window.meter=new AudioContext();
       await ctx.resume();
       const output=ctx.createMediaStreamDestination(),tone=ctx.createOscillator(),level=ctx.createGain();
       level.gain.value=0;tone.connect(level).connect(output);tone.start();
       window.signal=()=>{level.gain.value=0.18;window.signalAt=performance.now()/1000;};
       this.ontrack({streams:[output.stream],track:output.stream.getAudioTracks()[0]});
       this.dc.dispatchEvent(new Event("open"));
       const emit=type=>this.dc.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({type})}));
       emit("session.started");emit("output_audio_buffer.started");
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
     return Response.json({sessionId:"loopback",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true,engines:null});
   };
 });
 await page.addScriptTag({content:app.text});
 try{
   await page.getByTestId("niza-launcher-start").click();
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
 }catch(error){
   console.log(await page.evaluate(()=>({starts,stages,status:document.body.innerText.slice(0,350)})),errors);
   throw error;
 }
}finally{await browser.close();}
