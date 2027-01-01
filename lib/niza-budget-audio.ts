const plain=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
export const priceQuestion="Hay prestaciones sin precio. ¿Confirmas guardar el presupuesto con esos valores por definir?";
export function acceptsBudgetClip(text:string){
  return /^(?:niza[, ]+)?(?:si|(?:si[, ]+)?guarda(?:lo)?)(?:[, ]+por favor)?[.!]?$/.test(plain(text));
}
export function budgetClipFailure(clip:string|null|undefined,denied:boolean){
  if(denied||clip===null)return {reason:"price_not_authorized",message:"No se confirmó el guardado. El borrador se conserva. No reintentes sin una nueva orden."};
  if(!clip)return {reason:"price_audio_unavailable",message:"No pude comprobar la respuesta completa. El borrador sigue intacto. No reintentes esta confirmación. Si el profesional vuelve a pedir guardar, solicita una nueva confirmación."};
  return null;
}
export function heardPriceQuestion(text:string){
  return /(?:^|[.¡!\s])¿?confirmas guardar el presupuesto con esos valores por definir\?$/.test(plain(text));
}

// El audio sólo vive en memoria. No cerrar las pistas compartidas con Live.
export function watchBudgetAnswer(mic:MediaStream,remote:MediaStream,valid:()=>boolean){
  const ctx=new AudioContext();
  const meter=(stream:MediaStream)=>{
    const a=ctx.createAnalyser();a.fftSize=2048;
    ctx.createMediaStreamSource(stream).connect(a);
    const data=new Float32Array(a.fftSize);
    return ()=>{a.getFloatTimeDomainData(data);let sum=0;for(const x of data)sum+=x*x;return sum/data.length>0.0001;};
  };
  let input,output;
  try{input=meter(mic);output=meter(remote);}catch(e){void ctx.close();throw e;}
  const started=performance.now(),controller=new AbortController();
  let question="",lastOutput=0,lastInput=0,voiced=0,begin=0,claimed=false;
  let recorder:MediaRecorder|undefined;
  const chunks:Blob[]=[];
  const cancel=()=>{
    controller.abort();clearInterval(timer);
    if(recorder?.state==="recording")recorder.stop();
    chunks.length=0;
    if(ctx.state!=="closed")void ctx.close();
  };
  const timer=setInterval(()=>{
    const now=performance.now();
    if(!valid()||document.hidden||now-started>20000||!mic.active||!remote.active)return cancel();
    if(ctx.state!=="running")return;
    if(!recorder&&input())return cancel();
    if(output()){lastOutput=now;if(recorder)cancel();return;}
    if(!recorder){
      if(!lastOutput||now-lastOutput<200||!heardPriceQuestion(question))return;

      try{
        recorder=new MediaRecorder(mic);
        recorder.ondataavailable=e=>{if(!controller.signal.aborted&&e.data.size)chunks.push(e.data);};
        recorder.onerror=cancel;
        recorder.start();begin=now;
      }catch{cancel();}
    }else if(input()){
      if(recorder.state!=="recording")return cancel();
      lastInput=now;voiced++;
    }
  },30);
  return {cancel,output(delta:string){
    if(recorder&&delta.trim())return cancel();
    question=(question+delta).slice(-500);
  },async take(){
    if(claimed||!recorder||!lastInput)return "";
    claimed=true;
    const r=recorder;
    try{
      const until=performance.now()+2500;
      while(performance.now()-lastInput<850&&performance.now()<until&&!controller.signal.aborted)
        await new Promise(resolve=>setTimeout(resolve,50));
      if(!valid()||controller.signal.aborted||voiced<5||performance.now()-lastInput<850||ctx.state!=="running")return "";
      await new Promise<void>((resolve,reject)=>{
        r.onstop=()=>resolve();controller.signal.addEventListener("abort",()=>reject(),{once:true});r.stop();
      });
      if(!valid()||!chunks.length)return "";
      const form=new FormData();
      form.set("audio",new Blob(chunks,{type:r.mimeType}),r.mimeType.includes("mp4")?"answer.mp4":"answer.webm");
      form.set("durationMs",String(Math.round(performance.now()-begin)));
      const res=await fetch("/api/audio-transcription",{method:"POST",body:form,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
      const text=res.ok?(await res.json() as {text?:unknown}).text:null;
      if(!valid()||controller.signal.aborted||typeof text!=="string")return "";
      // null distingue una respuesta terminada sin autorización de una captura que no llegó.
      return acceptsBudgetClip(text)?text:null;
    }catch{return "";}finally{cancel();}
  }};
}
