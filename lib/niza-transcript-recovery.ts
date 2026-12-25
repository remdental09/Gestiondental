/**
 * Respaldo de transcripción por intervención, no por herramienta.
 * El audio permanece en RAM, se corta por voz/silencio y nunca se sube si llegó el final nativo.
 * Sin reproducción de la orden: el destinatario solo puede cerrar el turno ya observado.
 */
export type RecoveryStamp={turn:number;scope:string;partial:string};
type Clip={scope:string;frames:Int16Array[];samples:number;voiced:number;lastVoice:number;ended:number;stamp?:RecoveryStamp;deadline?:number};
const RATE=16000, PRE=RATE*.25, QUIET=RATE*.7, MAX=RATE*35, MIN_VOICE=RATE*.12;
const nativeGrace=450, maxAge=4500;
export const recoveryDeadlineMs=8500;
const normalized=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
/** El transcriptor no puede contradecir ni omitir las palabras que sí llegaron. */
export function compatibleRecovery(partial:string,full:string){
  const a=normalized(partial),b=normalized(full);
  return !!a&&!!b&&full.length<=600&&(b===a||b.startsWith(a+" "));
}
export function recoveryWave(frames:readonly Int16Array[],samples:number):Blob{
  const buf=new ArrayBuffer(44+samples*2),v=new DataView(buf);
  const ascii=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
  ascii(0,"RIFF");v.setUint32(4,36+samples*2,true);ascii(8,"WAVE");ascii(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,RATE,true);
  v.setUint32(28,RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,"data");v.setUint32(40,samples*2,true);
  let offset=44;for(const frame of frames)for(const sample of frame){v.setInt16(offset,sample,true);offset+=2;}
  return new Blob([buf],{type:"audio/wav"});
}
type RecoveryEnv={
  stamp:()=>RecoveryStamp|null;
  scope:()=>string;
  now:()=>number;
  valid:()=>boolean;
  transcribe:(wav:Blob,ms:number,signal:AbortSignal)=>Promise<string>;
  accept:(stamp:RecoveryStamp,text:string)=>boolean;
  observe:(state:"requested"|"recovered"|"failed"|"discarded")=>void;
  newVoice:()=>void;
  suspendAuthority:()=>void;
};
/** Un solo segmento candidato, sin cola, sin almacenamiento y una sola solicitud por segmento. */
export class TranscriptRecovery {
  private clip?:Clip;
  private pre:Int16Array[]=[];
  private preSamples=0;
  private quietSamples=0;
  private blocked=true; // empezar en mitad de una frase no habilita un guardado
  private requested=false;
  private lastPartial=0;
  private pending?:AbortController;
  private finished=false;
  private priorTurn?:number;
  private ambiguous=false;
  private env:RecoveryEnv;
  constructor(env:RecoveryEnv){this.env=env;}
  private erase(){
    this.pending?.abort();this.pending=undefined;
    this.clip=undefined;this.pre=[];this.preSamples=0;this.lastPartial=0;this.requested=false;
    this.finished=false;
  }
  cancel(){this.erase();this.blocked=true;this.quietSamples=0;this.priorTurn=undefined;this.ambiguous=false;}
  interrupt(){this.env.suspendAuthority();this.cancel();}
  // Un evento final real tiene prioridad, incluso si el respaldo ya se estaba enviando.
  nativeFinal(){this.cancel();}
  speechStart(){if(this.clip?.stamp)this.cancel();}
  // Invalida un turno anterior ante cambios de ficha, sesión, pausa, entrevista ajena o audio interrumpido.
  frame(samples:Int16Array,voice:boolean,isolated:boolean){
    const now=this.env.now(),scope=this.env.scope();
    if(!this.env.valid()){this.interrupt();return;}
    if(!isolated){
      // La salida puede empezar después de capturar el turno. Solo conservar el tramo ya sellado,
      // sin voz nueva en el micrófono; nunca grabar sobre la respuesta de Niza.
      this.pre=[];this.preSamples=0;this.blocked=true;this.quietSamples=0;
      if(voice)this.interrupt();else if(!this.clip?.ended)this.cancel();else this.tick();
      return;
    }
    if(this.clip&&this.clip.scope!==scope)this.cancel();
    if(!voice){
      this.quietSamples+=samples.length;
      if(this.blocked&&this.quietSamples>=PRE)this.blocked=false;
    }else if(this.blocked){this.quietSamples=0;return;}
    if(voice&&(!this.clip||this.clip.ended)){
      // Si llega otra intervención mientras se transcribe la anterior, abortar; nunca arrastrar su "sí".
      if(this.clip){
        this.priorTurn=this.clip.stamp?.turn;
        this.ambiguous=true;
        this.erase();
      }
      this.env.newVoice();
      this.clip={scope,frames:[...this.pre],samples:this.preSamples,voiced:0,lastVoice:0,ended:0};
      this.pre=[];this.preSamples=0;
    }
    if(voice)this.quietSamples=0;
    if(this.clip&&!this.clip.ended){
      const c=this.clip;
      c.frames.push(samples);c.samples+=samples.length;
      if(voice){c.voiced+=samples.length;c.lastVoice=c.samples;}
      if(c.samples>MAX){this.cancel();return;}
      if(c.samples-c.lastVoice>=QUIET){
        if(c.voiced<MIN_VOICE){this.cancel();return;}
        c.ended=now;
      }
    }else if(!voice){
      this.pre.push(samples);this.preSamples+=samples.length;
      while(this.preSamples>PRE&&this.pre.length){this.preSamples-=this.pre.shift()!.length;}
    }
    this.tick();
  }
  /** Solo se vincula después de que el coordinador acepte palabras reales del proveedor. */
  partial(stamp:RecoveryStamp,newTurn=false){
    const c=this.clip,now=this.env.now();
    if(!c||!this.env.valid()||c.scope!==stamp.scope||!normalized(stamp.partial)||c.ended&&now-c.ended>maxAge)return;
    if(this.ambiguous){
      if(!newTurn||this.priorTurn===undefined||this.priorTurn===stamp.turn){this.cancel();return;}
      this.ambiguous=false;this.priorTurn=undefined;
    }
    if(c.stamp&&c.stamp.turn!==stamp.turn){this.cancel();return;}
    if(this.requested){
      // Un nuevo delta puede cambiar el sentido; nunca usar la respuesta de una versión anterior.
      if(c.stamp?.partial!==stamp.partial)this.cancel();
      return;
    }
    c.deadline??=now+recoveryDeadlineMs;c.stamp={...stamp};this.lastPartial=now;this.tick();
  }
  private same(c:Clip,stamp:RecoveryStamp){
    const current=this.env.stamp();
    return this.clip===c&&this.env.valid()&&this.env.scope()===stamp.scope&&
      current?.turn===stamp.turn&&current.scope===stamp.scope&&current.partial===stamp.partial;
  }
  tick(){
    const c=this.clip,now=this.env.now();
    if(!this.env.valid()||c&&c.scope!==this.env.scope()){this.interrupt();return;}
    if(!c)return;
    if(c.deadline&&now>=c.deadline&&!this.finished){this.cancel();return;}
    if(!c.ended||this.requested)return;
    if(now-c.ended>maxAge){this.cancel();return;}
    if(!c.stamp||now-Math.max(c.ended,this.lastPartial)<nativeGrace)return;
    const stamp=c.stamp;
    if(!this.same(c,stamp)){this.cancel();return;}
    this.requested=true;
    const controller=new AbortController();this.pending=controller;
    const wave=recoveryWave(c.frames,c.samples);c.frames=[];this.pre=[];this.preSamples=0;
    this.env.observe("requested");
    const timeout=setTimeout(()=>controller.abort(),Math.max(1,(c.deadline??now)-now));
    void (async()=>{
      try{
        const text=await this.env.transcribe(wave,Math.round(c.samples/RATE*1000),controller.signal);
        if(controller.signal.aborted||!this.same(c,stamp))return;
        if(!compatibleRecovery(stamp.partial,text)||!this.env.accept(stamp,text)){this.env.observe("discarded");return;}
        this.env.observe("recovered");
      }catch{if(this.clip===c&&!this.finished)this.env.observe("failed");}
      finally{
        clearTimeout(timeout);
        if(this.clip===c){this.finished=true;this.pending=undefined;c.frames=[];}
      }
    })();
  }
  /** Compartida por herramientas de todos los motores; no relanza ninguna llamada. */
  has(turn:number){return !!this.clip?.stamp&&this.clip.stamp.turn===turn&&!this.finished&&!!this.clip.deadline&&this.env.now()<this.clip.deadline&&this.env.valid();}
  async wait(turn:number,stillCurrent:()=>boolean){
    const clip=this.clip;
    // Una sola fecha límite absoluta para todas las herramientas del mismo turno.
    while(this.clip===clip&&this.has(turn)&&stillCurrent()){
      this.tick();await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
}

/** Captura mono efímera desde la misma pista ya autorizada para Live. Salida siempre muda. */
export function attachTranscriptRecovery(ctx:AudioContext,read:()=>{mic:MediaStream|null;remote:MediaStream|null;valid:boolean;quiet:boolean},recovery:TranscriptRecovery){
  let source:MediaStreamAudioSourceNode|undefined,remoteSource:MediaStreamAudioSourceNode|undefined;
  let processor:ScriptProcessorNode|undefined,mute:GainNode|undefined,mic:MediaStream|null=null,remote:MediaStream|null=null,analyser:AnalyserNode|undefined;
  let remoteSamples:Float32Array<ArrayBuffer>|undefined;
  let closed=false;
  const disconnect=()=>{source?.disconnect();if(processor)processor.onaudioprocess=null;processor?.disconnect();mute?.disconnect();remoteSource?.disconnect();source=processor=remoteSource=analyser=mute=undefined;mic=remote=null;remoteSamples=undefined;recovery.interrupt();};
  const activeTrack=(stream:MediaStream|null)=>stream?.getAudioTracks().some(t=>t.enabled&&!t.muted&&t.readyState==="live");
  const sync=()=>{
    if(closed)return;
    const s=read();
    if(!s.valid||ctx.state!=="running"||!activeTrack(s.mic)){disconnect();return;}
    if(s.mic!==mic||s.remote!==remote){
      disconnect();mic=s.mic;remote=s.remote;
      try{
        source=ctx.createMediaStreamSource(mic!);
        processor=ctx.createScriptProcessor(2048,1,1);
        mute=ctx.createGain();mute.gain.value=0;
        processor.connect(mute);mute.connect(ctx.destination);source.connect(processor);
        if(remote&&!s.quiet){remoteSource=ctx.createMediaStreamSource(remote);analyser=ctx.createAnalyser();analyser.fftSize=1024;remoteSource.connect(analyser);remoteSamples=new Float32Array(analyser.fftSize);}
        processor.onaudioprocess=e=>{
          const current=read();
          if(!current.valid||!activeTrack(current.mic)||current.mic!==mic||current.remote!==remote){recovery.interrupt();return;}
          // No se recupera audio mezclado con la voz de Niza ni cuando se desconoce su salida.
          let isolated=current.quiet;
          if(analyser&&remoteSamples&&activeTrack(remote)){
            analyser.getFloatTimeDomainData(remoteSamples);let sum=0;for(const x of remoteSamples)sum+=x*x;
            isolated=sum/remoteSamples.length<0.00006;
          }
          const data=e.inputBuffer.getChannelData(0),factor=e.inputBuffer.sampleRate/RATE,n=Math.floor(data.length/factor);
          if(!n)return;
          const pcm=new Int16Array(n);let power=0;
          for(let i=0;i<n;i++){const a=Math.floor(i*factor),b=Math.min(data.length,Math.max(a+1,Math.floor((i+1)*factor)));let x=0;for(let j=a;j<b;j++)x+=data[j];x/=(b-a);power+=x*x;pcm[i]=Math.round(Math.max(-1,Math.min(1,x))*32767);}
          recovery.frame(pcm,power/n>0.0001,isolated);
        };
      }catch{disconnect();}
    }
    recovery.tick();
  };
  const timer=setInterval(sync,100);sync();
  const visibility=()=>{if(document.hidden)disconnect();};
  document.addEventListener("visibilitychange",visibility);
  return ()=>{if(closed)return;closed=true;clearInterval(timer);document.removeEventListener("visibilitychange",visibility);disconnect();if(ctx.state!=="closed")void ctx.close();};
}

export async function transcribeRecovery(wav:Blob,ms:number,signal:AbortSignal){
  const form=new FormData();form.set("audio",wav,"turno.wav");form.set("durationMs",String(ms));
  const res=await fetch("/api/audio-transcription",{method:"POST",body:form,signal});
  if(!res.ok)throw Error("transcription");
  const result=await res.json() as {text?:unknown};
  if(typeof result.text!=="string")throw Error("transcription");
  return result.text;
}
