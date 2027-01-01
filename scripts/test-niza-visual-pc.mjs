// Laboratorio sin red. Dos pares WebRTC reales. La fuente de pestaña o el puente
// nativo se sustituyen por la captura JPEG de esta página local sin datos clínicos.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {resolve} from "node:path";
const require=createRequire(process.env.NIZA_BROWSER_MODULES?resolve(process.env.NIZA_BROWSER_MODULES,"package.json"):import.meta.url);
const {chromium}=require("playwright");
const {build}=require("esbuild");
const {outputFiles:[bundle]}=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {VisualRescue,reserveRescue} from "./lib/live-visual-rescue.ts";
  import {runLiveComputer, preciseControl} from "./lib/live-computer.ts";
  import {runLiveUi} from "./lib/live-ui.ts";
  Object.assign(window,{VisualRescue,reserveRescue,runLiveComputer,preciseControl,runLiveUi});
`},bundle:true,write:false,define:{"process.env.NODE_ENV":'"production"'}});
// El Chromium reducido de Playwright en Linux puede carecer de H264.
// El entorno de integración tiene Chrome y debe comprobar la recepción en el segundo par.
const ci=process.env.GITHUB_ACTIONS==="true";
const browser=await chromium.launch({...(ci&&!process.env.CHROMIUM?{channel:"chrome"}:{executablePath:process.env.CHROMIUM}),args:["--no-sandbox","--allow-loopback-in-peer-connection","--disable-features=WebRtcHideLocalIpsWithMdns","--autoplay-policy=no-user-gesture-required"]});
try{
 for(const desktop of [false,true]){
  const page=await browser.newPage({viewport:{width:960,height:540}});
  await page.route("**/*",route=>route.request().isNavigationRequest()?route.fulfill({contentType:"text/html",body:`
    <meta charset="utf-8"><style>body{background:#0745d7}button,input{font-size:28px}</style>
    <main><button onclick="window.clicks++">Imaginología</button><input aria-label="Número de teléfono">
    <button>Editar</button><button>Editar</button></main>`}):route.abort());
  await page.goto("https://speakdent.cl/",{waitUntil:"domcontentloaded",timeout:6000});
  await page.addScriptTag({content:bundle.text});
  assert.ok(await page.evaluate(()=>RTCRtpSender.getCapabilities("video")?.codecs.some(c=>c.mimeType.toLowerCase()==="video/h264")),
    "Se requiere un navegador con H264 para comprobar el rescate visual");
  const jpeg=(await page.screenshot({type:"jpeg"})).toString("base64");

  const result=await page.evaluate(async({desktop,jpeg})=>{

    const left=new RTCPeerConnection({iceServers:[]}), right=new RTCPeerConnection({iceServers:[]});
    const receiver=document.createElement("video");
    receiver.muted=true;receiver.autoplay=true;
    right.ontrack=e=>{receiver.srcObject=new MediaStream([e.track]);};
    window.clicks=0;
    const log=[],states=[];
    let source,clock,handle;
    if(desktop){
      const bridge=new EventTarget();
      window.chrome??={};window.chrome.webview=bridge;window.speakDentDesktop=1;
      const emit=data=>bridge.dispatchEvent(new MessageEvent("message",{data}));
      bridge.postMessage=msg=>{
        if(msg==="niza.status")emit({nizaEnabled:true});
        if(msg.startsWith("niza.start:"))clock=setInterval(()=>emit({id:msg.slice(11),jpeg}),150);
        if(msg.startsWith("niza.end:"))clearInterval(clock);
      };
    }else{
      const img=new Image();img.src="data:image/jpeg;base64,"+jpeg;await img.decode();
      const canvas=document.createElement("canvas");canvas.width=960;canvas.height=540;
      const draw=()=>canvas.getContext("2d").drawImage(img,0,0);
      clock=setInterval(draw,150);draw();
      navigator.mediaDevices.setCaptureHandleConfig=c=>{handle=c.handle;};
      navigator.mediaDevices.getDisplayMedia=async()=>{
        const stream=canvas.captureStream(5);
        source=stream.getVideoTracks()[0];
        source.getSettings=()=>({displaySurface:"browser"});
        source.getCaptureHandle=()=>({handle,origin:location.origin});
        return stream;
      };
    }
    reserveRescue(left,false,true);
    left.getTransceivers()[0].setCodecPreferences(RTCRtpReceiver.getCapabilities("video").codecs.filter(c=>c.mimeType.toLowerCase()==="video/h264"));
    const negotiate=async(from,to,description)=>{
      await from.setLocalDescription(description);
      if(from.iceGatheringState!=="complete")await new Promise(resolve=>{setTimeout(resolve,2500);from.onicegatheringstatechange=()=>{if(from.iceGatheringState==="complete")resolve();};});

      await to.setRemoteDescription(from.localDescription);
    };
    await negotiate(left,right,await left.createOffer());
    await negotiate(right,left,await right.createAnswer());
    // Si el laboratorio carece de red, observa también la pista antes del emisor.
    // No se sustituye getStats ni se simula un envío correcto.
    const network=left.localDescription.sdp.includes("a=candidate:");
    const sender=left.getSenders()[0];
    const sourceView=document.createElement("video");sourceView.muted=true;sourceView.autoplay=true;
    const replace=sender.replaceTrack.bind(sender);
    let localBlue=false;
    sender.replaceTrack=async track=>{
      if(track)sourceView.srcObject=new MediaStream([track]);
      return replace(track);
    };
    const sample=setInterval(()=>{
      if(sourceView.readyState<2)return;
      const ctx=document.createElement("canvas").getContext("2d");
      ctx.drawImage(sourceView,0,0,100,100);
      const [r,g,b]=ctx.getImageData(50,50,1,1).data;
      if(b>150&&r<60&&g<115)localBlue=true;
    },50);
    if(network)for(let n=0;n<30&&left.connectionState!=="connected";n++)await new Promise(r=>setTimeout(r,100));
    const rescue=new VisualRescue(s=>states.push(s));
    rescue.connect(left,"gpt-live-1.2",()=>{},true);
    if(!desktop)await rescue.authorize();
    const run=async(name,args)=>{
      const response=await (name==="list_buttons"?runLiveUi:runLiveComputer)(name,args);
      return JSON.parse(await rescue.outcome(name,JSON.stringify(response),1,()=>true,reason=>{
        log.push(reason);return {step:(key,code)=>log.push(key+"."+code),endStall:r=>log.push(r)};
      },args,()=>preciseControl(args,name)));
    };
    const alias=await run("find_ui_element",{query:"celular",kind:"control"});
    const button=await run("list_buttons",{query:"el botón de imaginología"});
    const before=states.includes("sharing");
    const ambiguous=preciseControl({query:"Editar"},"list_buttons");
    const wrong=preciseControl({query:"celular",context:"ausente"},"list_buttons");
    const missing=await run("look_at_screen",{query:"visor radiográfico"});
    const pixel=document.createElement("canvas").getContext("2d");
    let blue=false;
    for(let i=0;network&&i<30&&!blue;i++){
      if(receiver.readyState>=2){
        pixel.drawImage(receiver,0,0,100,100);
        const [r,g,b]=pixel.getImageData(50,50,1,1).data;
        blue=b>150&&r<60&&g<115;
      }
      if(!blue)await new Promise(resolve=>setTimeout(resolve,80));
    }
    const shot=await run("look_at_screen",{query:"Imaginología"});
    const ref=shot.view.join(" ").match(/\be\d+\b/)?.[0];
    if(ref)await run("click",{ref});
    await new Promise(resolve=>setTimeout(resolve,80));
    const stopped=!left.getSenders()[0].track;
    clearInterval(sample);rescue.close();clearInterval(clock);left.close();right.close();
    return {network,localBlue,alias:alias.matches?.[0]?.label,button:button.matches?.[0]?.label,before,ambiguous,wrong,video:!!missing.visualRescue,blue,log,states,clicks,stopped,empty:document.querySelector("input").value===""};
  },{desktop,jpeg});
  console.log(desktop?"Windows":"Chrome",result);
  assert.equal(result.alias,"Número de teléfono");assert.equal(result.button,"Imaginología");
  assert.equal(result.before,false);assert.ok(!result.ambiguous&&!result.wrong&&result.empty);
  assert.ok(result.localBlue);
  if(ci)assert.ok(result.network,"El laboratorio de integración debe establecer WebRTC local");
  if(result.network)assert.ok(result.video&&result.blue&&result.log.includes("video_frames.ok"));
  else assert.ok(!result.video&&!result.blue&&result.log.includes("video_frames.failed"));
  assert.equal(result.clicks,1);assert.equal(result.stopped,true);
  await page.close();
 }
}finally{await browser.close();}
