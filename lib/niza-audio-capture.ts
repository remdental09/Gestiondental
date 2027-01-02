import {spokenQuestion,minimumVoiced,needsEvidence,packRecording,type Recording,type PrivateState} from "./niza-audio-incident.ts";
import type {Operation} from "./niza-operations.ts";
import {libraryEndpoint,libraryEvent,mainEvent} from "./niza-voice-library.ts";
import {recoveryWave,recoveryDeadlineMs,reviewFinalWaitMs} from "./niza-transcript-recovery.ts";

export const incidentEndpoint="/api/live/voice-incidents?action=";
const grantKey="speakdent.voice.review.v2";
export type Grant={scope:string;grant:string;until:number};
export function pendingConsent(scope:string,consume=false):Grant|undefined{
  try{
    const item:Grant|null=JSON.parse(sessionStorage.getItem(grantKey)||"null");
    if(consume||item&&item.until<=Date.now())sessionStorage.removeItem(grantKey);
    if(item&&scope&&item.scope===scope&&item.until>Date.now()&&item.grant)return item;
  }catch{/* El modo privado no debe activar una grabación. */}
}
export function setConsent(value?:Grant){
  if(value)sessionStorage.setItem(grantKey,JSON.stringify(value));
  else sessionStorage.removeItem(grantKey);
}

// Todas las sesiones de voz comparten el bloqueo. Escuchar un clip exige uso exclusivo,
// también respecto de otras pestañas del mismo navegador.
export function voiceLock(mode:"shared"|"exclusive"):Promise<(()=>void)|undefined>{
  if(!navigator.locks)return Promise.resolve(mode==="shared"?()=>{}:undefined);
  return new Promise(resolve=>{
    void navigator.locks.request("speakdent-niza-voice",{mode,ifAvailable:true},lock=>{
      if(!lock){resolve(undefined);return;}
      return new Promise<void>(release=>resolve(release));
    }).catch(()=>resolve(mode==="shared"?()=>{}:undefined));
  });
}

// Búfer circular en memoria. Solo se extrae el inicio suave aún sin asignar.
// Nunca se copia el historial del turno anterior ni se envía la sesión completa.
class MicBuffer{
  private data=new Int16Array(3840);
  private cursor=0;
  private available=0;
  write(frame:Int16Array,free:boolean){
    if(!free){this.clear();return;}
    const tail=frame.length>this.data.length?frame.subarray(-this.data.length):frame;
    const room=this.data.length-this.cursor;
    if(tail.length<=room)this.data.set(tail,this.cursor);
    else{
      this.data.set(tail.subarray(0,room),this.cursor);
      this.data.set(tail.subarray(room),0);
    }
    this.cursor=(this.cursor+tail.length)%this.data.length;
    this.available=Math.min(this.available+tail.length,this.data.length);
  }
  start(){
    const n=this.available,from=(this.cursor+this.data.length-n)%this.data.length;
    const head=this.data.subarray(from,from+n),out=new Int16Array(n);
    out.set(head);out.set(this.data.subarray(0,n-head.length),head.length);
    this.clear();
    return out;
  }
  clear(){if(this.available)this.data.fill(0);this.cursor=this.available=0;}
}

// El coordinador puede cerrar los diagnósticos hasta tres minutos después.
const retentionMs=200000, maxTurns=64, maxSamples=180*16000, maxPending=256;
const pauseSamples=160*16,maxSegmentSamples=35*16000;
type Boundary={frame:number;n:number;voiced:number;silence:number;at:number};
class Segment{
  owner?:number;
  earlyFinal=false;
  // Posible corte después del último parcial. Solo se confirma si Live abre
  // otra intervención y existen muestras nuevas tras una pausa local.
  boundary?:Boundary;
  brief?:Boundary;
  split(spanMs:number){
    // Un cambio rápido de ítem puede llegar tras una pausa inferior a 160 ms.
    // Solo dividir si el intervalo de Live confirma las muestras de la cola
    // con margen de un cuadro a 44,1 kHz. Nunca dividir por tiempo a solas.
    const b=this.boundary??(this.brief&&spanMs>=120&&Math.abs((this.n-this.brief.n)/16-spanMs)<=24?this.brief:undefined);
    if(!b||this.cut||this.voiced<=b.voiced)return;
    const next=new Segment();
    next.frames=this.frames.splice(b.frame);
    next.created=b.at;next.n=this.n-b.n;next.voiced=this.voiced-b.voiced;
    next.silence=this.silence;next.ended=this.ended;
    this.n=b.n;this.voiced=b.voiced;this.silence=b.silence;this.ended=b.at;
    this.boundary=this.brief=undefined;
    return next;
  }
  cut:""|"mixed"|"overlap"|"limit"|"interrupted"|"boundary"="";
  frames:Int16Array[]=[];
  n=0;voiced=0;silence=0;
  ended=0;
  created=Date.now();
  add(frame:Int16Array,voice:boolean,remote=false){
    if(this.ended)return;
    const remaining=maxSegmentSamples-this.n;
    if(frame.length>remaining){
      this.cut="limit";this.ended=Date.now();
      if(!remaining)return;
      frame=frame.slice(0,remaining);
    }
    if(voice&&this.owner!==undefined&&this.silence>=80*16){
      const at={frame:this.frames.length,n:this.n,voiced:this.voiced,silence:this.silence,at:Date.now()};
      // La segunda pausa puede ser interna a una orden cuyo primer parcial aún no llegó.
      if(this.silence>=pauseSamples)this.boundary??=at;
      else this.brief??=at;
    }
    this.frames.push(frame);this.n+=frame.length;
    if(voice){this.voiced+=frame.length;this.silence=0;}
    else this.silence+=frame.length;
    if(this.silence>=(remote?48000:11200))this.ended=Date.now();
  }
  // Solo se une el tramo nuevo cuando Live lo atribuye al mismo turno. Conservar
  // al final las últimas palabras de una rectificación, incluso al alcanzar el límite.
  prepend(previous:Segment){
    this.frames=[...previous.frames,...this.frames];
    this.n+=previous.n;this.voiced+=previous.voiced;
    this.cut||=previous.cut;
    if(this.n>maxSegmentSamples){
      this.cut="limit";
      let skip=0,trim=this.n-maxSegmentSamples;
      while(trim>=this.frames[skip].length){
        trim-=this.frames[skip].length;
        skip++;
      }
      this.frames=this.frames.slice(skip);
      if(trim)this.frames[0]=this.frames[0].slice(trim);
      this.n=maxSegmentSamples;
    }
    this.voiced=Math.min(this.n,this.voiced);
  }
  wave(short=false){return this.voiced>=(short?1:minimumVoiced)?recoveryWave(this.frames,this.n):undefined;}
}
type Question={id:string;offer:string;said:string;audio?:Segment;order?:Segment;origin:string;turn:number};
type Loss="audio_library_upload"|"audio_library_interrupted"|"audio_library_no_clip"|"audio_library_mixed"|"audio_library_expired"|"audio_library_context_change"|"audio_library_capacity"|"audio_library_no_words"|"audio_library_assigned";
type Utterance={output?:Segment;outputAt?:number;partial:string;incompatible:string;turn:number;live:string;final:boolean;reference:string;audio:Segment;question?:Question;sent?:boolean;
  calls?:Operation[];timer?:ReturnType<typeof setTimeout>};
type Delivery=(e:Operation,body:Blob,signal:AbortSignal,linked:Operation[])=>Promise<boolean>;

// La revocación también debe soltar el cuerpo de audio mientras espera su acuse
// o entre dos intentos. Colgar con entrega autorizada no revoca esta señal.
function waitForUpload(signal:AbortSignal,ms:number,receipt?:Promise<boolean>){
  return new Promise<boolean>(resolve=>{
    const finish=(ok:boolean)=>{
      clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      resolve(ok);
    };
    const abort=()=>finish(false);
    const timer=setTimeout(()=>finish(!receipt),ms);
    if(signal.aborted){abort();return;}
    signal.addEventListener("abort",abort,{once:true});
    receipt?.then(finish,abort);
  });
}

export async function uploadIncident(grant:Grant,receipt:Promise<boolean>|undefined,body:Blob,signal:AbortSignal,endpoint=incidentEndpoint,report?:(status:"receipt"|"upload"|"saved")=>void){
  if(signal.aborted)return false;
  if(!receipt){report?.("receipt");return false;}
  const accepted=await waitForUpload(signal,endpoint===libraryEndpoint?45000:15000,receipt);
  if(!accepted||signal.aborted||Date.now()>=grant.until){
    if(!signal.aborted)report?.("receipt");
    return false;
  }
  for(let attempt=0;attempt<(endpoint===libraryEndpoint?3:1);attempt++){
    if(attempt&&!await waitForUpload(signal,350*attempt))return false;
    if(signal.aborted)return false;
    if(Date.now()>=grant.until){report?.("receipt");return false;}
    try{
      const res=await fetch(endpoint+"store",{method:"POST",body,cache:"no-store",signal,redirect:"error",
        headers:{"x-niza-grant":grant.grant,...(attempt?{"x-niza-audio-retry":"1"}:{})}});
      if(res.ok&&(await res.json() as {ok?:boolean}).ok===true){report?.("saved");return true;}
      if(res.status<500&&res.status!==409&&res.status!==429)break;
    }catch{if(signal.aborted)return false;}
  }
  report?.("upload");return false;
}

/** Permiso permanente del desarrollador, si lo activó en el Centro de Simulación. Sin él no se graba. */
export async function libraryPermit(signal:AbortSignal):Promise<Grant|undefined|null>{
  const controller=new AbortController(),abort=()=>controller.abort();
  if(signal.aborted)return;
  signal.addEventListener("abort",abort,{once:true});
  const timeout=setTimeout(abort,5000);
  try{
    const res=await fetch(libraryEndpoint+"arm",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal,
      body:"{}",headers:{"Content-Type":"application/json"}});
    const data=res.ok?await res.json() as Partial<Grant>:undefined;
    if((data as {off?:boolean})?.off===true)return null;
    if(data?.grant&&data.scope&&Number(data.until)>Date.now())return data as Grant;
  }catch{/* Una falla de red nunca enciende la grabación. */}
  finally{clearTimeout(timeout);signal.removeEventListener("abort",abort);}
}

// Observador pasivo. Nunca accede a herramientas ni entrega texto al coordinador.
export class IncidentCapture{
  model="";
  // Una herramienta puede terminar antes de llegar el texto del mismo turno.
  // Nunca se asigna una llamada al último micrófono por proximidad.
  private early=new Map<number,Operation[]>();
  // Índice de acuses sin PCM ni transcripciones, independiente del caché de audio.
  private deliveries=new Map<number,{id:string;at:number;ok:Promise<boolean>;revoked:boolean;
    blockedMailFlow?:string}>();
  private linked?:(event:Operation,recordingId:string)=>void;
  private latest=0;
  private nextSweep=0;
  private trim(keep:number){
    if(!this.library)return;
    const seen=new Map<Segment,number>();
    let samples=0;
    for(const u of this.turns.values()){
      for(const s of [u.audio,u.output,u.question?.order,u.question?.audio]){
        if(!s)continue;
        if(!seen.has(s))samples+=s.n;
        seen.set(s,(seen.get(s)??0)+1);
      }
    }
    if(samples<=maxSamples&&this.turns.size<=maxTurns)return;
    const priority=(u:Utterance)=>this.waiting(u.turn)?3:u.calls?.length?2:u.sent?0:1;
    const candidates=[...this.turns.values()].filter(u=>u.turn!==keep).sort((a,b)=>priority(a)-priority(b));
    for(const old of candidates){
      if(samples<=maxSamples&&this.turns.size<=maxTurns)break;
      this.flush(old);
      this.turns.delete(old.turn);
      for(const s of [old.audio,old.output,old.question?.order,old.question?.audio]){
        if(!s)continue;
        const count=seen.get(s)!-1;
        if(!count)samples-=s.n;
        seen.set(s,count);
      }
      if(!old.sent)this.missing.set(old.turn,"audio_library_capacity");
      if(this.missing.size>maxPending)this.missing.delete(this.missing.keys().next().value!);
    }
  }
  private turns=new Map<number,Utterance>();
  private mic?:Segment;
  // Live puede anunciar el turno antes de que el navegador entregue su primer cuadro.
  // La reserva no contiene muestras. Solo se consume tras una pausa y con voz nueva.
  private ahead?:{turn:number;text:string;at:number;previous:Segment;span:number;final?:boolean};
  // Solo audio aislado. Un inicio débil puede preceder al detector de voz.
  private buffer?:MicBuffer;
  private missing=new Map<number,Loss>();
  private prefix?:Segment;
  private interrupted=false;
  // Reserva de revisión, solo durante una intervención señalada por Live.
  // Nunca se une al PCM limpio ni se presta al turno siguiente.
  private simultaneous?:{audio:Segment;started:number;last:number;turn?:number;stopped?:number};
  private gap:Loss="audio_library_no_clip";
  private pending?:Question;
  // Salida real del canal remoto. Una pregunta conversacional no es una
  // confirmación, no arma permisos y nunca entra al motor de órdenes.
  private outgoing?:Question & {at:number;done?:boolean;key?:string};
  private remoteLead?:MicBuffer;
  private discardOutput(){
    this.outgoing=undefined;
    this.remoteLead?.clear();
  }
  private spoken(){
    const q=this.outgoing;
    return q&&q.turn===this.latest&&Date.now()-q.at<35000&&
      q.audio&&!q.audio.cut&&q.audio.voiced>=minimumVoiced&&spokenQuestion(q.said)?q:undefined;
  }
  private candidate(){
    if(this.pending||!this.library||this.question()||this.skipped.has(this.latest))return;
    const order=this.turns.get(this.latest);
    if(!order||this.mic&&this.mic.owner!==order.turn&&!this.mic.ended)return;
    if(this.outgoing&&this.outgoing.turn!==order.turn)this.discardOutput();
    return this.outgoing??={id:"spoken-"+order.turn,at:Date.now(),turn:order.turn,
      offer:"",origin:order.live,order:order.audio,said:""};
  }
  private alarms=new Map<string,{turn:number;timer:ReturnType<typeof setTimeout>}>();
  private waiting(turn:number){
    for(const alarm of this.alarms.values())if(alarm.turn===turn)return true;
    return false;
  }
  private activeQuestion?:string;
  private skipped=new Set<number>();
  private context="";
  private cancel=new AbortController();
  private expires:ReturnType<typeof setTimeout>;
  private current:()=>string;
  private question:()=>string|undefined;
  private send:Delivery;
  // Biblioteca autorizada: se guarda cada turno y no solo los atascos.
  private library:boolean;
  private lost?:(reason:Loss,event:Operation)=>void;
  private notice:(state:"off"|"saved"|"missing")=>void;
  constructor(until:number,scope:()=>string,question:()=>string|undefined,send:Delivery,notice:IncidentCapture["notice"],library=false,lost?:IncidentCapture["lost"],linked?:IncidentCapture["linked"]){
    this.linked=linked;
    this.lost=lost;
    this.library=library;
    if(library){this.buffer=new MicBuffer();this.remoteLead=new MicBuffer();}
    this.current=scope;this.question=question;this.send=send;this.notice=notice;
    this.expires=setTimeout(()=>this.stop(),Math.max(0,until-Date.now()));
  }
  private valid(){
    if(this.cancel.signal.aborted)return false;
    const context=this.current();
    if(!context){this.stop();return false;}
    if(this.context!==context){this.clear();this.context=context;}
    if(this.pending&&this.pending.id!==this.question())this.pending=undefined;
    const now=Date.now();
    if(now>=this.nextSweep){
      this.nextSweep=now+1000;
      for(const [turn,u] of this.turns)if(now-u.audio.created>retentionMs&&!this.waiting(turn)){
        this.flush(u);this.turns.delete(turn);
      }
      for(const [turn,d] of this.deliveries)if(now-d.at>retentionMs)this.deliveries.delete(turn);
      for(const [turn,events] of this.early)if(now-events[0].at>retentionMs){
        this.early.delete(turn);this.loss(events,this.missing.get(turn)??"audio_library_expired");
      }
      this.trim(this.latest);
    }
    if(this.outgoing&&now-this.outgoing.at>=35000)this.discardOutput();
    if(this.pending?.order&&now-this.pending.order.created>200000)this.pending=undefined;
    return true;
  }
  clear(deliver=false){
    if(!deliver)for(const d of this.deliveries.values())d.revoked=true;
    for(const u of this.turns.values())clearTimeout(u.timer);
    this.discardOutput();this.deliveries.clear();this.latest=0;this.nextSweep=0;
    this.simultaneous=undefined;this.ahead=undefined;this.missing.clear();this.early.clear();this.turns.clear();this.pending=undefined;this.prefix=undefined;this.buffer?.clear();this.activeQuestion=undefined;this.interrupted=false;this.gap="audio_library_no_clip";this.mic=undefined;this.skipped.clear();this.targets.clear();this.snapshots.clear();
    for(const alarm of this.alarms.values())clearTimeout(alarm.timer);
    this.alarms.clear();
  }
  private uploads=new AbortController();
  stop(deliver=false){
    if(this.cancel.signal.aborted)return;
    if(!deliver)this.uploads.abort();
    this.cancel.abort();clearTimeout(this.expires);this.clear(deliver);this.notice("off");
  }
  /** Al colgar, el navegador no siempre avisa el cierre del canal: la biblioteca no depende de ese aviso. */
  hangUp(){if(this.library)this.finish();}
  private loss(events:Operation[],reason:Loss){
    if(!this.library||!mainEvent(events))return;
    for(const e of events)if(libraryEvent(e))this.lost?.(reason,e);
    this.notice("missing");
  }
  /** Al colgar entrega lo ya oído. Detener la grabación descarta lo pendiente. */
  finish(){
    if(this.cancel.signal.aborted)return;
    if(this.library&&this.valid()){
      for(const u of this.turns.values())this.flush(u);
      for(const [turn,events] of this.early)this.loss(events,this.missing.get(turn)??"audio_library_no_words");
    }
    this.stop(true);
  }
  disconnect(outputOnly=false){
    if(!this.library)return;
    this.ahead=undefined;
    this.simultaneous=undefined;
    if(!outputOnly){
      const output=this.turns.get(this.latest)?.output;
      if(output&&!output.ended&&output.silence<pauseSamples)output.cut="interrupted";
      this.discardOutput();
    }
    this.buffer?.clear();this.prefix=undefined;this.interrupted=true;this.gap="audio_library_interrupted";
    if(this.mic&&!this.mic.ended){
      if(this.mic.silence<pauseSamples)this.mic.cut=outputOnly?"overlap":"interrupted";
      this.mic.ended=Date.now();
    }
    this.mic=undefined;
  }
  frame(samples:Int16Array,voice:boolean,isolated:boolean,simultaneous=false){
    if(!this.valid())return;
    const side=this.simultaneous;
    if(side){
      const now=Date.now();
      if(now-side.started>35000||side.stopped&&now-side.stopped>500||isolated&&voice){
        this.simultaneous=undefined;
      }else if(!side.stopped&&!isolated&&simultaneous&&voice){
        side.audio.add(samples,true);side.last=now;
      }else if(side.last&&!side.stopped&&!isolated){
        side.audio.add(new Int16Array(samples.length),false);
      }
    }
    if(!isolated){
      this.ahead=undefined;
      if(this.mic&&!this.mic.ended){
        // Si ya hubo una pausa y el micrófono está en silencio, solo
        // empezó la salida de Niza. Nunca copiar un cuadro no aislado.
        if(!this.library||voice||this.mic.silence<pauseSamples)this.mic.cut="overlap";
        this.mic.ended=Date.now();
      }
      this.prefix=undefined;this.buffer?.clear();this.interrupted=true;this.gap="audio_library_mixed";
      return;
    }
    const reservation=this.ahead;
    if(reservation&&(Date.now()-reservation.at>300||reservation.previous!==this.mic||
        this.latest!==reservation.turn||this.pending||this.activeQuestion||this.skipped.has(reservation.turn)))this.ahead=undefined;
    const free=!this.mic||!!this.mic.ended;
    if(voice&&(!this.mic||this.mic.ended)){
      const prev=this.mic;
      this.prefix=this.library&&!this.interrupted&&prev&&prev.silence>=11200&&Date.now()-prev.ended<800&&
        !this.pending&&!this.activeQuestion&&prev.owner===undefined?prev:undefined;
      const question=this.pending??this.spoken();
      this.interrupted=false;this.mic=new Segment();this.activeQuestion=question?.id;
      if(question?.audio)question.audio.ended||=Date.now();
      const lead=this.buffer?.start();
      if(lead?.length)this.mic.add(lead,false);
      if(!question)this.discardOutput();
    }
    this.buffer?.write(samples,free&&!voice);
    this.mic?.add(samples,voice);
    if(voice&&this.ahead&&this.mic&&this.mic!==this.ahead.previous&&this.mic.owner===undefined){
      const a=this.ahead;
      this.ahead=undefined;
      this.words(a.turn,a.text,false,false,a.span,false);
      // El final puede adelantarse al primer cuadro. Mantener el segmento
      // abierto hasta la pausa real, sin adjudicarle muestras de su vecino.
      const bound=this.turns.get(a.turn);
      if(a.final&&bound&&bound.audio===this.mic){
        bound.final=true;
        bound.audio.earlyFinal=true;
      }
    }
    if(this.mic?.ended&&Date.now()-this.mic.ended>10000){this.mic=undefined;this.gap="audio_library_expired";}
  }
  remote(samples:Int16Array,voice:boolean){
    if(!this.valid())return;
    if(!this.pending&&!this.outgoing&&!voice){
      if(this.library&&this.turns.has(this.latest))this.remoteLead?.write(samples,true);
      return;
    }
    if(voice)this.ahead=undefined;
    if(voice&&this.outgoing?.audio?.ended&&!this.activeQuestion)this.discardOutput();
    const q=this.pending??this.candidate();
    if(!q||q.audio?.ended)return;
    if(!q.audio){
      if(!voice){this.remoteLead?.write(samples,true);return;}
      q.audio=new Segment();
      const lead=this.remoteLead?.start();
      if(lead?.length)q.audio.add(lead,false,true);
      // Guardar la salida en el turno que la originó, incluso si no es una
      // pregunta o si la siguiente orden ya comenzó al llegar el acuse.
      const u=this.library&&this.turns.get(q.turn);
      if(u&&!u.sent&&q.turn===this.latest){
        if(!u.output)u.output=q.audio;
        else {
          // Conservar la pregunta aislada del resto de la salida. Comparten
          // referencias a cuadros, no una copia del audio ni del micrófono.
          if(u.output.ended&&!u.output.cut)u.output.ended=0;
          if(lead?.length)u.output.add(lead,false,true);
        }
      }
    }
    q.audio.add(samples,voice,true);
    if(this.library){
      const owner=this.turns.get(q.turn);
      if(owner?.output&&!owner.sent&&q.turn===this.latest){
        if(owner.output!==q.audio)owner.output.add(samples,voice,true);
        if(voice)owner.outputAt=Date.now();
      }
    }
  }
  ask(id:string,offer:string,turn:number|undefined){
    if(!this.valid()||!id||id!==this.question()||this.pending?.id===id)return;
    this.ahead=undefined;
    const u=[...this.turns.values()].at(-1);
    if(turn===undefined||this.skipped.has(turn)||u&&u.turn>turn)return;
    const order=u?.turn===turn?u:undefined;
    if(order)order.audio.ended||=Date.now();
    this.prefix=undefined;this.buffer?.clear();
    this.discardOutput();
    this.pending={id,offer:offer.slice(0,4000),said:"",order:order?.audio,origin:order?.live??"",turn};
  }
  output(delta:unknown,done:boolean,key=""){
    if(!this.valid()||typeof delta!=="string"||!delta)return;
    if(this.pending){
      this.pending.said=(done?delta:this.pending.said+delta).slice(0,4000);
      return;
    }
    let q=this.candidate();
    if(!q)return;
    if((q.key&&key&&q.key!==key)||q.done&&!done){
      this.discardOutput();q=this.candidate();if(!q)return;
    }
    if(key)q.key=key;
    q.said=(done?delta:q.said+delta).slice(-4000);
    q.done=done;
  }
  outputEvent(raw:Record<string,unknown>){
    const m=raw.type==="response.event"?raw.event as Record<string,unknown>|undefined:raw;
    const type=String(m?.type);
    if(this.library&&type==="input_audio_buffer.speech_started"&&this.valid()){
      this.simultaneous={audio:new Segment(),started:Date.now(),last:0};
    }
    if(type==="input_audio_buffer.speech_stopped"&&this.simultaneous)this.simultaneous.stopped=Date.now();
    if(type==="response.cancelled"||type==="response.canceled"||type==="output_audio_buffer.cleared"){
      const u=this.turns.get(this.latest);
      if(u?.output&&this.outgoing?.audio)u.output.cut="interrupted";
      this.discardOutput();return;
    }
    const match=/^(?:session\.output_transcript|response\.(?:audio_transcript|output_audio_transcript))\.(delta|done|completed)$/.exec(type);
    if(!m||!match)return;
    const done=match[1]!=="delta",key=m.response_id??raw.response_id??m.item_id;
    this.output(done?m.transcript??m.text:m.delta,done,typeof key==="string"?key:"");
  }
  words(turn:number,text:string,final:boolean,recovered=false,spanMs=0,begin=false){
    if(!this.valid()||this.skipped.has(turn))return;
    if(this.ahead&&turn>=this.ahead.turn){
      if(turn===this.ahead.turn&&!recovered&&!begin&&text.trim()&&Date.now()-this.ahead.at<=300&&
         !this.pending&&!this.activeQuestion&&!this.interrupted&&this.mic===this.ahead.previous){
        if(!this.ahead.final||final)this.ahead.text=text.slice(0,4000);
        if(final)this.ahead.final=true;
        return;
      }
      else this.ahead=undefined;
    }
    let u=this.turns.get(turn);
    if(!u){
      if(this.library&&(turn<this.latest||this.deliveries.has(turn)))return;
      const prev=this.mic;
      const prior=prev?.owner===undefined?undefined:this.turns.get(prev.owner);
      if(this.library&&begin&&!recovered&&prev&&prior&&prior.turn<turn&&prior.turn===this.latest&&
         (!prior.final||prev.earlyFinal&&!prev.ended&&prior.turn+1===turn)&&!prior.sent&&!prior.reference&&!this.pending&&!this.activeQuestion&&!this.interrupted){
        const split=prev.split(spanMs);
        if(split)this.mic=split;
        // Si el parcial se adelantó a los cuadros, cerrar la voz anterior.
        // Solo otro texto del turno podrá reclamar las nuevas muestras.
        else if(!prev.ended){
          if(prev.silence<pauseSamples)prev.cut="boundary";
          prev.ended=Date.now();
        }
      }
      if(this.library&&begin&&!recovered&&text.trim()&&prev&&prior&&prior.turn+1===turn&&
         prior.turn===this.latest&&!this.pending&&!this.activeQuestion&&!this.interrupted&&
         prev.ended&&!prev.cut&&prev.silence>=pauseSamples&&Date.now()-prev.ended<1000){
        this.ahead={turn,text:text.slice(0,4000),at:Date.now(),previous:prev,span:spanMs,final};
      }
      const spoken=this.spoken();
      this.latest=Math.max(turn,this.latest);
      let audio=this.mic;
      const side=this.simultaneous;
      if(side){
        if(!begin||recovered||!text.trim()||side.turn!==undefined||!side.last||Date.now()-side.last>500||
           audio&&audio.owner===undefined)this.simultaneous=undefined;
        else{
          side.turn=turn;audio=side.audio;audio.cut="mixed";
        }
      }
      if(!audio||audio.ended&&Date.now()-audio.ended>10000||audio.owner!==undefined){
        if(this.library){
          this.missing.set(turn,!audio?this.gap:
            audio.ended&&Date.now()-audio.ended>10000?"audio_library_expired":"audio_library_assigned");
          if(this.missing.size>maxPending)this.missing.delete(this.missing.keys().next().value!);
        }
        return;
      }
      this.ahead=undefined;
      this.missing.delete(turn);
      audio.owner=turn;
      const offered=this.pending??spoken;
      const question=this.activeQuestion===offered?.id?offered:undefined;
      if(question===spoken&&spoken)this.activeQuestion=undefined;
      this.discardOutput();
      // Un texto tardío solo puede recuperar un inicio sin asignar si el intervalo
      // de Live abarca ambos tramos. Nunca usar palabras de otro turno como prueba.
      if(audio.cut!=="mixed"&&this.prefix&&!question&&!recovered&&Number.isFinite(spanMs)&&spanMs<=35000&&
        spanMs>=(audio.n+this.prefix.n)/16-180)audio.prepend(this.prefix);
      this.prefix=undefined;
      this.pending=undefined;
      u={turn,audio,partial:"",incompatible:"",live:"",reference:"",final:false,question:question&&question.turn+1===turn?question:undefined};
      this.turns.set(turn,u);
      const early=this.early.get(turn);
      this.early.delete(turn);
      for(const e of early??[])this.observe(e,turn);
      if(this.library)this.trim(turn);
      else if(this.turns.size>3){
        const free=[...this.turns.keys()].find(id=>id!==turn&&!this.waiting(id));
        const old=free??(this.turns.size>6?this.turns.keys().next().value:undefined);
        if(old!==undefined){this.flush(this.turns.get(old));this.turns.delete(old);}
      }
    }else if(!recovered&&!u.final&&!u.reference&&!this.pending&&!this.activeQuestion&&
       this.mic&&this.mic!==u.audio&&text!==u.live&&[...this.turns.values()].at(-1)===u&&
       this.mic.owner===undefined&&(!this.library||turn===this.latest&&!u.sent&&(!u.audio.cut||
         // El mismo turno sigue creciendo tras una pérdida breve. Conservar
         // únicamente las dos orillas limpias y mantener la marca de revisión.
         !begin&&!final&&text.startsWith(u.live)&&u.live.trim()&&
         (u.audio.cut==="overlap"||u.audio.cut==="interrupted")&&
         this.mic.created-u.audio.ended<=2000&&Date.now()-u.audio.ended<=4000))){
      this.mic.owner=turn;
      this.mic.prepend(u.audio);
      u.audio=this.mic;
    }
    u.audio.boundary=u.audio.brief=undefined;
    if(recovered)u.reference=text.slice(0,4000);
    else {u.live=text.slice(0,4000);u.final=final;if(!final)u.partial=u.live;}
    if(final)u.audio.ended||=Date.now();
  }
  incompatible(turn:number,text:string){
    if(!this.library||!this.valid()||this.skipped.has(turn))return;
    const u=this.turns.get(turn);
    if(u&&!u.final&&u.partial)u.incompatible=text.trim().slice(0,4000);
  }
  private snapshots=new Map<string,PrivateState>();
  private session=crypto.randomUUID();
  snapshot(key:string,turn:number|undefined,explicit:number|undefined,screen:{patientId?:number;patient?:string;section:string;tab?:string}|undefined,args:string){
    if(!this.valid()||turn===undefined||this.skipped.has(turn))return;
    const target=!explicit||!screen?.patientId?"unknown":explicit===screen.patientId?"match":"different";
    const state:PrivateState={at:Date.now(),session:this.session,turn,target,section:(screen?.section??"").slice(0,320),tab:(screen?.tab??"").slice(0,320)};
    if(target==="match"){
      state.patientId=explicit;
      state.patient=screen?.patient?.slice(0,320);
    }
    // Sin copiar argumentos libres, contenido de documentos ni datos de la ficha de fondo.
    const input=JSON.parse(args||"{}");
    if(target!=="different")for(const field of ["reviewId","revision","draftId","kind","operation"] as const){
      const v=input?.[field];
      if((typeof v==="string"||Number.isSafeInteger(v))&&String(v).length<=320)state[field]=String(v);
    }
    this.snapshots.set(key,state);
    if(this.snapshots.size>64)this.snapshots.delete(this.snapshots.keys().next().value!);
  }
  private targets=new Map<number,number>();
  target(turn:number|undefined,id?:number){
    if(!this.valid()||turn===undefined||!id)return;
    if(this.ahead?.turn===turn&&this.targets.has(turn-1)&&this.targets.get(turn-1)!==id)this.ahead=undefined;
    const prior=this.targets.get(turn);
    const parent=this.turns.get(turn)?.question?.turn??this.pending?.turn??this.spoken()?.turn;
    const inherited=parent===turn-1?this.targets.get(parent):undefined;
    if(prior!==undefined&&prior!==id||inherited!==undefined&&inherited!==id){
      this.loss(this.early.get(turn)??this.turns.get(turn)?.calls??[],"audio_library_context_change");
      this.disconnect();
      const saved=this.deliveries.get(turn);if(saved)saved.revoked=true;
      this.skipped.add(turn);this.early.delete(turn);clearTimeout(this.turns.get(turn)?.timer);this.turns.delete(turn);this.pending=undefined;
    }
    this.targets.set(turn,id);
    if(this.targets.size>maxPending)this.targets.delete(this.targets.keys().next().value!);
  }
  // Una llamada sin texto solo puede señalar el audio nuevo de su propia pregunta.
  unanswered(id:string,turn?:number){
    if(!this.valid()||!this.pending||id!==this.pending.id||id!==this.activeQuestion||
       turn!==this.pending.turn+1||this.turns.has(turn))return;
    this.words(turn,"",false);
  }
  observe(e:Operation,turn?:number){
    if(!this.valid())return;
    if(turn===undefined||this.skipped.has(turn)){
      this.loss([e],turn===undefined?"audio_library_no_words":"audio_library_context_change");return;
    }
    clearTimeout(this.alarms.get(e.id)?.timer);this.alarms.delete(e.id);
    const saved=this.deliveries.get(turn);
    // Reintentar el envío con el mismo turno bloqueado no crea otra voz.
    // Mantener la acción en el diagnóstico y vincularla al audio confirmado.
    // Otra sesión, un resultado distinto o una respuesta nueva quedan aparte.
    const sameBlockedMail=this.linked&&e.tool==="send_budget_email"&&e.result==="blocked"&&
      e.signal==="review_turn_same"&&saved?.blockedMailFlow===e.flow;
    if(saved&&saved.at+retentionMs>=Date.now()&&(e.tool==="intent_review"||sameBlockedMail)&&libraryEvent(e)){
      if(e.id===saved.id)return;
      // El resultado de intención puede llegar al cerrar la sesión. Ya existe
      // un archivo para este turno. Esperar su acuse real, sin subir otra copia.
      const signal=this.uploads.signal;
      void saved.ok.then(ok=>{
        if(signal.aborted||saved.revoked||this.skipped.has(turn))return;
        if(ok)this.linked?.(e,saved.id);
        else this.lost?.("audio_library_upload",e);
      }).catch(()=>{});
      return;
    }
    if(this.library&&!this.turns.has(turn)&&e.mode!=="text"&&e.tool!=="audio_route_check"){
      if(e.tool==="intent_review"&&!mainEvent([e])&&!this.early.has(turn))return;
      const pending=this.early.get(turn)??[];
      const next=pending.filter(x=>x.id!==e.id);
      if(next.length===64)this.loss([next.shift()!],"audio_library_capacity");
      this.early.set(turn,[...next,e]);
      let total=0;
      for(const events of this.early.values())total+=events.length;
      if(total>maxPending){
        const first=[...this.early].find(([,events])=>events.every(x=>x.tool==="intent_review"))?.[0]??this.early.keys().next().value!;
        const events=this.early.get(first)!;
        this.early.delete(first);
        this.loss(events,this.missing.get(first)??"audio_library_capacity");
      }
      return;
    }
    if(e.result==="running"&&this.turns.has(turn)){
      // El plazo de tres minutos comienza al llamar la herramienta, no al comenzar el dictado.
      const timer=setTimeout(()=>{
        try{this.store({...e,result:"stalled"},turn,e);}
        finally{this.alarms.delete(e.id);}
      },Math.max(0,e.at+180000-Date.now()));
      this.alarms.set(e.id,{turn,timer});
      return;
    }
    this.store(e,turn,e);
  }
  private store(e:Operation,turn:number,receipt:Operation){
    if(!this.valid()||!(this.library?libraryEvent(e):needsEvidence(e))||this.skipped.has(turn))return;
    const u=this.turns.get(turn);
    if(!u||(!this.library&&u.sent))return;
    if(this.library){
      // Un turno puede tener varias acciones: esperar a que se asiente y guardar una sola grabación.
      if((u.sent&&e.tool==="intent_review")||u.calls?.some(x=>x.id===e.id))return;
      if(u.calls?.length===64){
        this.flush(u);
        if(u.calls?.length===64)u.calls.shift();
      }
      (u.calls??=[]).push(e);this.receipts.set(e,receipt);
      if(e.tool==="intent_review"&&u.timer)return;
      const settled=()=>{
        if(!this.valid()||this.turns.get(turn)!==u||this.waiting(turn))return;
        if(turn===this.latest&&u.outputAt&&Date.now()-u.outputAt<1200&&u.output&&!u.output.ended){
          u.timer=setTimeout(settled,1200);return;
        }
        this.flush(u);
      };
      clearTimeout(u.timer);u.timer=setTimeout(settled,u.final||u.reference||u.incompatible?8000:(u.question?reviewFinalWaitMs:recoveryDeadlineMs)+1500);
      return;
    }
    this.deliver(u,e,receipt);
  }
  private receipts=new WeakMap<Operation,Operation>();
  private flush(u?:Utterance){
    if(!u)return;
    clearTimeout(u.timer);u.timer=undefined;
    const e=mainEvent(u.calls??[]);
    if(e)this.deliver(u,e,this.receipts.get(e)??e);
  }
  private deliver(u:Utterance,e:Operation,receipt:Operation){
    const turn=u.turn;
    const q=u.question,clip=u.audio.wave(this.library);
    if(!clip){this.loss(u.calls??[e],"audio_library_no_clip");u.calls=[];return;}
    // Si cuelga o no contesta, la pregunta efectivamente pronunciada se
    // conserva junto a la orden. Un texto propuesto nunca sustituye su audio.
    const follow=!q&&this.library&&turn===this.latest?this.spoken():undefined;
    const clips:Recording["clips"]=q?{order:q.order?.wave(),question:q.audio?.wave(),reply:clip}:
      {order:clip,question:follow?.audio?.wave()};
    // Las preguntas sin respuesta ya viajan en question. Nunca reproducir
    // la pista remota como orden o como aceptación del profesional.
    if(this.library&&u.output&&u.output!==follow?.audio)clips.output=u.output.wave(true);
    const state=this.snapshots.get(e.id);
    const related=(u.calls??[]).filter(x=>x!==e);
    const links=related.map(({id,flow,at,tool,result})=>({id,flow,at,tool,result}));
    const capture=this.library?{session:this.session,turn,voiced:u.audio.voiced,cut:u.audio.cut,
      partial:u.partial,incompatible:u.incompatible}:undefined;
    const body=packRecording({capture,...(links?.length?{links}:{}),...(state?.turn===turn&&Math.abs(state.at-e.at)<=10000?{state}:{}),event:e,model:this.model,live:u.live,final:u.final,reference:u.reference,
      origin:q?.origin??"",question:q?.said??follow?.said??"",offer:q?.offer??""},clips,!!u.output?.cut);
    u.sent=true;u.calls=[];
    // En la biblioteca, colgar no corta una entrega ya preparada: el servidor vuelve a comprobar el permiso.
    const signal=this.library?this.uploads.signal:this.cancel.signal;
    const ok=this.send(receipt,body,signal,related.map(call=>this.receipts.get(call)??call)).catch(()=>false);
    if(this.library){
      u.audio.ended||=Date.now();
      const blockedMailFlow=e.tool==="send_budget_email"&&e.result==="blocked"&&e.signal==="review_turn_same"?e.flow:undefined;
      this.deliveries.set(turn,{id:e.id,at:Date.now(),ok,revoked:false,blockedMailFlow});
      if(this.deliveries.size>maxPending)this.deliveries.delete(this.deliveries.keys().next().value!);
    }
    void ok.then(saved=>{if(!this.cancel.signal.aborted)this.notice(saved?"saved":"missing");});
  }
}
