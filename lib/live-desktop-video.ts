type Bridge = EventTarget & {postMessage(message:string):void};
export function desktopBridge(){
  const host=window as Window & {speakDentDesktop?:number;chrome?:{webview?:Bridge}};
  if(host.speakDentDesktop===1&&window===window.top&&location.origin==="https://speakdent.cl")
    return host.chrome?.webview;
}

// El lienzo solo convierte los JPEG del WebView en una pista WebRTC. Nunca reconstruye el DOM.
export function desktopFrames(bridge:Bridge,current:()=>boolean,stop:()=>void){
  const id=crypto.randomUUID();
  const canvas=document.createElement("canvas");
  canvas.width=1280;
  canvas.height=720;
  const context=canvas.getContext("2d",{alpha:false});
  if(!context)throw Error();
  const track=canvas.captureStream(4).getVideoTracks()[0];
  track.enabled=false;
  let closed=false,decoding=false;
  let resolve!:(ok:boolean)=>void;
  const ready=new Promise<boolean>(done=>{resolve=done;});
  const valid=()=>!closed&&current()&&!document.hidden&&document.hasFocus()&&
    !document.querySelector('input[type="password"]:not([hidden])');
  let watchdog=setTimeout(stop,1800);
  const receive=async(event:Event)=>{
    const data=(event as MessageEvent).data;
    if(closed||data?.id!==id)return;
    if(data.ended||!valid())return stop();
    if(decoding||typeof data.jpeg!=="string")return;
    decoding=true;
    try{
      const binary=atob(data.jpeg);
      const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
      const image=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}));
      try{
        if(!valid()){if(!closed)stop();return;}
        const scale=Math.min(canvas.width/image.width,canvas.height/image.height);
        const w=image.width*scale,h=image.height*scale;
        context.clearRect(0,0,canvas.width,canvas.height);
        context.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
        resolve(true);
        clearTimeout(watchdog);
        watchdog=setTimeout(stop,1800);
      }finally{image.close();}
    }catch{if(!closed)stop();}
    finally{decoding=false;}
  };
  const close=()=>{
    if(closed)return;
    closed=true;
    clearTimeout(watchdog);
    bridge.removeEventListener("message",receive);
    window.removeEventListener("blur",stop);
    track.stop();
    canvas.width=0;
    resolve(false);
    try{bridge.postMessage("niza.end:"+id);}catch{}
  };
  bridge.addEventListener("message",receive);
  window.addEventListener("blur",stop);
  try{bridge.postMessage("niza.start:"+id);}catch{close();throw Error();}
  return {track,ready,close,canvas};
}
