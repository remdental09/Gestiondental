// Dos pares WebRTC dentro de Chromium. Sólo micrófono sintético y página interceptada, sin proveedor.
import assert from "node:assert/strict";

export async function testVoiceStartup(build, chromium) {
  const source = await build({
    stdin: {contents: `
      import {LocalVoiceOffer,liveMicAccess} from "./lib/live-activation";
      import {createLiveVoiceTransport,waitForLiveRequest,waitForLiveTrack,LiveStartupTiming} from "./lib/live-startup";
      import {acquireMicStream,releaseMicStream} from "./lib/mic-stream";
      Object.assign(window,{LocalVoiceOffer,liveMicAccess,createLiveVoiceTransport,waitForLiveRequest,
        waitForLiveTrack,LiveStartupTiming,acquireMicStream,releaseMicStream});
    `,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"browser",format:"iife",
  });
  const browser = await chromium.launch({headless:true,...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}),
    args:["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,permissions:["microphone"]});
    await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:
      '<meta name="viewport" content="width=device-width, initial-scale=1"><button style="width:150px;height:100px">Hablar</button>'}));
    await page.goto("https://niza.test/");
    await page.addScriptTag({content:source.outputFiles[0].text});
    await page.evaluate(()=>{
      const pre = new window.LocalVoiceOffer();
      const button = document.querySelector("button");
      window.starts = 0;
      button.onpointerdown = e=>{ if(e.isTrusted && e.isPrimary) pre.prepare(); };
      button.onpointercancel = ()=>pre.cancel();
      const ice = peer=>new Promise(resolve=>{
        function check() {
          if(peer.iceGatheringState==="complete") {
            peer.removeEventListener("icegatheringstatechange",check);
            resolve();
          }
        }
        peer.addEventListener("icegatheringstatechange",check);
        check();
      });
      async function connect() {
        window.starts++;
        const access=window.liveMicAccess(new window.LiveStartupTiming("button"));
        const prepared=pre.take();
        const {peer,sender,channel,dcid}=prepared?.transport??window.createLiveVoiceTransport();
        const other=new RTCPeerConnection();
        let stream;
        try {
          const existing=window.starts===3 ? await navigator.mediaDevices.getUserMedia({audio:{noiseSuppression:false}}) : null;
          const mic=window.acquireMicStream(existing).then(async value=>{
            if(existing && existing!==value)throw Error("Se reabrió el micrófono");
            stream=value;
            access.capture();
            await sender.replaceTrack(stream.getAudioTracks()[0]);
            return {ok:true};
          }).catch(cause=>({ok:false,cause}));
          if(prepared){const error=await prepared.local;if(error)throw error;}
          else await peer.setLocalDescription(await peer.createOffer());
          await window.waitForLiveRequest(mic,access.permission,ice(peer));
          if(!access.allowed())throw Error("Permiso ausente");
          access.stop();
          const remote=other.createDataChannel("oai-events",{negotiated:true,id:dcid});
          const received=new Promise(resolve=>{channel.onmessage=e=>resolve(e.data);});
          remote.onopen=()=>remote.send("canal-local");
          await other.setRemoteDescription(peer.localDescription);
          await other.setLocalDescription(await other.createAnswer());
          await ice(other);
          await window.waitForLiveTrack(mic);
          await peer.setRemoteDescription(other.localDescription);
          const message=await received;
          let packets=0;
          for (let i=0; i<40 && !packets; i++) {
            await new Promise(r=>setTimeout(r,100));
            (await other.getStats()).forEach(s=>{if(s.type==="inbound-rtp" && s.kind==="audio")packets+=s.packetsReceived;});
          }
          return {prepared:!!prepared,message,packets};
        } finally {
          access.stop();
          peer.close();
          other.close();
          window.releaseMicStream(stream,0);
        }
      }
      button.onclick=()=>{window.connection=connect();};
    });
    await page.mouse.move(50,50);
    await page.mouse.down();
    await page.mouse.move(250,280);
    await page.mouse.up();
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(()=>window.starts),0);
    for(const tap of [true,false,true]) {
      if(tap) await page.locator("button").tap();
      else {await page.locator("button").focus();await page.keyboard.press("Enter");}
      const result=await page.evaluate(()=>Promise.race([window.connection,new Promise((_,reject)=>
        setTimeout(()=>reject(Error("La conexión WebRTC local excedió 15 s")),15000))]));
      assert.equal(result.prepared,tap);
      assert.equal(result.message,"canal-local");
      assert.ok(result.packets>0);
      console.log("OK WebRTC local",tap?"táctil":"teclado",result.packets,"paquetes de audio sintético");
    }
  } finally { await browser.close(); }
}
