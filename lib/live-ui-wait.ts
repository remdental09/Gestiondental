// Generación compartida por la pantalla de esta pestaña. Reanudar jamás
// reactiva promesas que pertenecían al turno interrumpido.
let generation:AbortController|undefined;
const currentGeneration=()=>generation??=new AbortController();
export function trackUiInterrupt() {
  const {signal} = currentGeneration();
  return () => signal.aborted;
}
export function interruptUiWaits() {
  const pending = generation;
  generation = undefined;
  pending?.abort();
}

// Observación de solo lectura. Agrupar mutaciones de React y conservar un
// sondeo para cambios CSS o .value que el navegador no anuncia al observador.
export function waitForUiMatch<T>(read:()=>T|null, timeout:number):Promise<T|null> {
  const {signal} = currentGeneration();
  return new Promise(resolve=>{
    const doc=typeof document==="undefined"?undefined:document;
    let observer:MutationObserver|undefined;
    let queued:ReturnType<typeof setTimeout>|undefined;
    let finished=false;
    function finish(value:T|null){
      if(finished)return;
      finished=true;
      clearTimeout(limit);clearTimeout(queued);clearInterval(poll);
      observer?.disconnect();
      signal.removeEventListener("abort",abort);
      doc?.removeEventListener?.("visibilitychange",check);
      resolve(value);
    }
    function abort(){finish(null);}
    function check(){
      if(finished)return;
      if(signal.aborted||doc?.hidden)return abort();
      try{
        const result=read();
        if(result!==null)finish(result);
      }catch{abort();}
    }
    const limit=setTimeout(()=>{check();abort();},timeout);
    const poll=setInterval(check,150);
    signal.addEventListener("abort",abort,{once:true});
    doc?.addEventListener?.("visibilitychange",check);
    if(doc?.documentElement&&typeof MutationObserver!=="undefined"){
      observer=new MutationObserver(()=>{
        if(!finished&&queued===undefined)queued=setTimeout(()=>{queued=undefined;check();},24);
      });
      observer.observe(doc.documentElement,{childList:true,subtree:true,characterData:true,
        attributes:true,attributeFilter:["hidden","aria-hidden","aria-label","open","value","data-state","data-live-tooth-detail"]});
    }
    check();
  });
}
