// Solo sobre el emisor de vídeo de un rescate ya autorizado. No solicita
// capturas ni lee controles. Se serializan los cambios incluso entre rescates.
const updates=new WeakMap<RTCRtpSender,Promise<void>>();
export function adaptWebVideo(sender:RTCRtpSender, safe:()=>boolean, quietMs=1300) {
  if(typeof sender.getParameters!=="function"||typeof sender.setParameters!=="function"||
     typeof MutationObserver==="undefined"||typeof document==="undefined"||!document.documentElement)return ()=>{};
  let closed=false, idle=false, reduced=false;
  let original:number|undefined;
  let timer:ReturnType<typeof setTimeout>;
  function update() {
    const pending=updates.get(sender)??Promise.resolve();
    const next=pending.then(async()=>{
      const low=!closed&&idle&&safe();
      if(low===reduced)return;
      const params=sender.getParameters();
      if(params.encodings?.length!==1)return;
      const encoding=params.encodings[0];
      if(low){
        original=encoding.maxFramerate;
        if(original!==undefined&&original<=1)return;
        encoding.maxFramerate=1;
      }else{
        // Otra política del navegador tiene prioridad.
        if(encoding.maxFramerate!==1){reduced=false;return;}
        if(original===undefined)delete encoding.maxFramerate;
        else encoding.maxFramerate=original;
      }
      await sender.setParameters(params);
      reduced=low;
    }).catch(()=>{/* El navegador puede rechazar cambios de codificación. */});
    updates.set(sender,next);
  }
  function activity(){
    if(closed)return;
    if(idle){idle=false;update();}
    clearTimeout(timer);
    timer=setTimeout(()=>{idle=true;update();},quietMs);
  }
  const observer=new MutationObserver(activity);
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,
    attributes:true,attributeFilter:["hidden","open","aria-expanded","data-state"]});
  const events=["scroll","input","resize","transitionstart","pointerdown"];
  for(const name of events)window.addEventListener(name,activity,true);
  activity();
  return ()=>{
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    observer.disconnect();
    for(const name of events)window.removeEventListener(name,activity,true);
    update();
  };
}

export function waitVideo(ms:number, signal:AbortSignal) {
  return new Promise<void>(resolve=>{
    if(signal.aborted)return resolve();
    const timer=setTimeout(done,ms);
    function done(){clearTimeout(timer);signal.removeEventListener("abort",done);resolve();}
    signal.addEventListener("abort",done,{once:true});
  });
}
