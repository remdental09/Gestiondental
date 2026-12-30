import {minimumVoiced,needsEvidence,packRecording,type Recording,type PrivateState} from "./niza-audio-incident.ts";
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
    const tail=frame.subarray(-this.data.length);
    const n=Math.min(tail.length,this.data.length-this.cursor);
    this.data.set(tail.subarray(0,n),this.cursor);
    this.data.set(tail.subarray(n),0);
    this.cursor=(this.cursor+tail.length)%this.data.length;
    this.available=free?Math.min(this.available+tail.length,this.data.length):0;
  }
  start(){
    const n=this.available,from=(this.cursor+this.data.length-n)%this.data.length;
    const head=this.data.subarray(from,from+n),out=new Int16Array(n);
    out.set(head);out.set(this.data.subarray(0,n-head.length),head.length);
    this.available=0;
    return out;
  }
  clear(){this.data.fill(0);this.cursor=this.available=0;}
}

class Segment{
  cut:""|"overlap"|"limit"|"interrupted"="";
  frames:Int16Array[]=[];
  n=0;voiced=0;silence=0;
  ended=0;
  created=Date.now();
  add(frame:Int16Array,voice:boolean){
    if(this.ended)return;
    const remaining=35*16000-this.n;
    if(frame.length>remaining){
      this.cut="limit";this.ended=Date.now();
      if(!remaining)return;
      frame=frame.slice(0,remaining);
    }
    this.frames.push(frame);this.n+=frame.length;
    if(voice){this.voiced+=frame.length;this.silence=0;}
    else this.silence+=frame.length;
    if(this.silence>=11200)this.ended=Date.now();
  }
  // Solo se une el tramo nuevo cuando Live lo atribuye al mismo turno. Conservar
  // al final las últimas palabras de una rectificación, incluso al alcanzar el límite.
  prepend(previous:Segment){
    this.frames=[...previous.frames,...this.frames];
    this.n+=previous.n;this.voiced+=previous.voiced;
    this.cut||=previous.cut;
    while(this.n>35*16000){
      this.cut="limit";
      const first=this.frames[0],trim=Math.min(first.length,this.n-35*16000);
      if(trim===first.length)this.frames.shift();else this.frames[0]=first.slice(trim);
      this.n-=trim;
    }
    this.voiced=Math.min(this.n,this.voiced);
  }
  wave(short=false){return this.voiced>=(short?1:minimumVoiced)?recoveryWave(this.frames,this.n):undefined;}
}
type Question={id:string;offer:string;said:string;audio?:Segment;order?:Segment;origin:string;turn:number};
type Loss="audio_library_interrupted"|"audio_library_no_clip"|"audio_library_mixed"|"audio_library_expired"|"audio_library_context_change"|"audio_library_capacity"|"audio_library_no_words"|"audio_library_assigned";
type Utterance={partial:string;incompatible:string;turn:number;live:string;final:boolean;reference:string;audio:Segment;question?:Question;sent?:boolean;
  calls?:Operation[];timer?:ReturnType<typeof setTimeout>};
type Delivery=(e:Operation,body:Blob,signal:AbortSignal,linked:Operation[])=>Promise<boolean>;

export async function uploadIncident(grant:Grant,receipt:Promise<boolean>|undefined,body:Blob,signal:AbortSignal,endpoint=incidentEndpoint,report?:(status:"receipt"|"upload"|"saved")=>void){
  if(signal.aborted)return false;
  if(!receipt){report?.("receipt");return false;}
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try{
    if(!await Promise.race([receipt,new Promise<false>(resolve=>{timeout=setTimeout(()=>resolve(false),endpoint===libraryEndpoint?45000:15000);})])||
       signal.aborted||Date.now()>=grant.until){if(!signal.aborted)report?.("receipt");return false;}
  }finally{clearTimeout(timeout);}
  for(let attempt=0;attempt<(endpoint===libraryEndpoint?3:1);attempt++){
    if(attempt)await new Promise(resolve=>setTimeout(resolve,350*attempt));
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
  private turns=new Map<number,Utterance>();
  private mic?:Segment;
  // Solo audio aislado. Un inicio débil puede preceder al detector de voz.
  private buffer?:MicBuffer;
  private missing=new Map<number,Loss>();
  private prefix?:Segment;
  private interrupted=false;
  private gap:Loss="audio_library_no_clip";
  private pending?:Question;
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
  constructor(until:number,scope:()=>string,question:()=>string|undefined,send:Delivery,notice:IncidentCapture["notice"],library=false,lost?:IncidentCapture["lost"]){
    this.lost=lost;
    this.library=library;
    if(library)this.buffer=new MicBuffer();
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
    for(const [turn,u] of this.turns)if(now-u.audio.created>200000&&!this.waiting(turn)){this.flush(u);this.turns.delete(turn);}
    if(this.pending?.order&&now-this.pending.order.created>200000)this.pending=undefined;
    return true;
  }
  clear(){
    for(const u of this.turns.values())clearTimeout(u.timer);
    this.missing.clear();this.early.clear();this.turns.clear();this.pending=undefined;this.prefix=undefined;this.buffer?.clear();this.activeQuestion=undefined;this.interrupted=false;this.gap="audio_library_no_clip";this.mic=undefined;this.skipped.clear();this.targets.clear();this.snapshots.clear();
    for(const alarm of this.alarms.values())clearTimeout(alarm.timer);
    this.alarms.clear();
  }
  private uploads=new AbortController();
  stop(deliver=false){
    if(this.cancel.signal.aborted)return;
    if(!deliver)this.uploads.abort();
    this.cancel.abort();clearTimeout(this.expires);this.clear();this.notice("off");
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
  disconnect(){
    if(!this.library)return;
    this.buffer?.clear();this.prefix=undefined;this.interrupted=true;this.gap="audio_library_interrupted";
    if(this.mic&&!this.mic.ended){
      this.mic.cut="interrupted";this.mic.ended=Date.now();
    }
    this.mic=undefined;
  }
  frame(samples:Int16Array,voice:boolean,isolated:boolean){
    if(!this.valid())return;
    if(!isolated){
      if(this.mic&&!this.mic.ended){this.mic.cut="overlap";this.mic.ended=Date.now();}
      this.prefix=undefined;this.buffer?.clear();this.interrupted=true;this.gap="audio_library_mixed";
      return;
    }
    const free=!this.mic||!!this.mic.ended;
    if(voice&&(!this.mic||this.mic.ended)){
      const prev=this.mic;
      this.prefix=this.library&&!this.interrupted&&prev&&prev.silence>=11200&&Date.now()-prev.ended<800&&
        !this.pending&&!this.activeQuestion&&![...this.turns.values()].some(t=>t.audio===prev)?prev:undefined;
      this.interrupted=false;this.mic=new Segment();this.activeQuestion=this.pending?.id;
      const lead=this.buffer?.start();
      if(lead?.length)this.mic.add(lead,false);
      if(this.pending?.audio)this.pending.audio.ended||=Date.now();
    }
    this.buffer?.write(samples,free&&!voice);
    this.mic?.add(samples,voice);
    if(this.mic?.ended&&Date.now()-this.mic.ended>10000){this.mic=undefined;this.gap="audio_library_expired";}
  }
  remote(samples:Int16Array,voice:boolean){
    if(!this.valid()||!this.pending)return;
    if(voice&&!this.pending.audio)this.pending.audio=new Segment();
    this.pending.audio?.add(samples,voice);
  }
  ask(id:string,offer:string,turn:number|undefined){
    if(!this.valid()||!id||id!==this.question()||this.pending?.id===id)return;
    const u=[...this.turns.values()].at(-1);
    if(turn===undefined||this.skipped.has(turn)||u&&u.turn>turn)return;
    const order=u?.turn===turn?u:undefined;
    if(order)order.audio.ended||=Date.now();
    this.prefix=undefined;this.buffer?.clear();
    this.pending={id,offer:offer.slice(0,4000),said:"",order:order?.audio,origin:order?.live??"",turn};
  }
  output(delta:unknown,done:boolean){
    if(this.valid()&&this.pending&&typeof delta==="string"&&delta)
      this.pending.said=(done?delta:this.pending.said+delta).slice(0,4000);
  }
  words(turn:number,text:string,final:boolean,recovered=false,spanMs=0){
    if(!this.valid()||this.skipped.has(turn))return;
    let u=this.turns.get(turn);
    if(!u){
      const audio=this.mic;
      if(!audio||audio.ended&&Date.now()-audio.ended>10000||[...this.turns.values()].some(t=>t.audio===audio)){
        if(this.library){
          this.missing.set(turn,!audio?this.gap:
            audio.ended&&Date.now()-audio.ended>10000?"audio_library_expired":"audio_library_assigned");
          if(this.missing.size>64)this.missing.delete(this.missing.keys().next().value!);
        }
        return;
      }
      this.missing.delete(turn);
      const question=this.activeQuestion===this.pending?.id?this.pending:undefined;
      // Un texto tardío solo puede recuperar un inicio sin asignar si el intervalo
      // de Live abarca ambos tramos. Nunca usar palabras de otro turno como prueba.
      if(this.prefix&&!question&&!recovered&&Number.isFinite(spanMs)&&spanMs<=35000&&
        spanMs>=(audio.n+this.prefix.n)/16-180)audio.prepend(this.prefix);
      this.prefix=undefined;
      this.pending=undefined;
      u={turn,audio,partial:"",incompatible:"",live:"",reference:"",final:false,question:question&&question.turn+1===turn?question:undefined};
      this.turns.set(turn,u);
      const early=this.early.get(turn);
      this.early.delete(turn);
      for(const e of early??[])this.observe(e,turn);
      if(this.turns.size>3){
        const free=[...this.turns.keys()].find(id=>id!==turn&&!this.waiting(id));
        const old=free??(this.turns.size>6?this.turns.keys().next().value:undefined);
        if(old!==undefined){this.flush(this.turns.get(old));this.turns.delete(old);}
      }
    }else if(!recovered&&!u.final&&!u.reference&&!this.pending&&!this.activeQuestion&&
       this.mic&&this.mic!==u.audio&&text!==u.live&&[...this.turns.values()].at(-1)===u&&
       ![...this.turns.values()].some(t=>t.audio===this.mic)){
      this.mic.prepend(u.audio);
      u.audio=this.mic;
    }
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
    const prior=this.targets.get(turn);
    const parent=this.turns.get(turn)?.question?.turn??this.pending?.turn;
    const inherited=parent===turn-1?this.targets.get(parent):undefined;
    if(prior!==undefined&&prior!==id||inherited!==undefined&&inherited!==id){
      this.loss(this.early.get(turn)??this.turns.get(turn)?.calls??[],"audio_library_context_change");
      this.disconnect();
      this.skipped.add(turn);this.early.delete(turn);clearTimeout(this.turns.get(turn)?.timer);this.turns.delete(turn);this.pending=undefined;
    }
    this.targets.set(turn,id);
    if(this.targets.size>64)this.targets.delete(this.targets.keys().next().value!);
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
    if(this.library&&!this.turns.has(turn)&&e.mode!=="text"&&e.tool!=="audio_route_check"){
      const pending=this.early.get(turn)??[];
      const next=pending.filter(x=>x.id!==e.id);
      if(next.length===64)this.loss([next.shift()!],"audio_library_capacity");
      this.early.set(turn,[...next,e]);
      if(this.early.size>6){
        const first=this.early.keys().next().value!;
        this.loss(this.early.get(first)!,this.missing.get(first)??"audio_library_capacity");
        this.early.delete(first);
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
      clearTimeout(u.timer);u.timer=setTimeout(()=>{if(this.valid()&&this.turns.get(turn)===u&&!this.waiting(turn))this.flush(u);
      },u.final||u.reference||u.incompatible?8000:(u.question?reviewFinalWaitMs:recoveryDeadlineMs)+1500);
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
    const clips:Recording["clips"]=q?{order:q.order?.wave(),question:q.audio?.wave(),reply:clip}:{order:clip};
    const state=this.snapshots.get(e.id);
    const related=(u.calls??[]).filter(x=>x!==e);
    const links=related.map(({id,flow,at,tool,result})=>({id,flow,at,tool,result}));
    const capture=this.library?{session:this.session,turn,voiced:u.audio.voiced,cut:u.audio.cut,
      partial:u.partial,incompatible:u.incompatible}:undefined;
    const body=packRecording({capture,...(links?.length?{links}:{}),...(state?.turn===turn&&Math.abs(state.at-e.at)<=10000?{state}:{}),event:e,model:this.model,live:u.live,final:u.final,reference:u.reference,
      origin:q?.origin??"",question:q?.said??"",offer:q?.offer??""},clips);
    u.sent=true;u.calls=[];
    // En la biblioteca, colgar no corta una entrega ya preparada: el servidor vuelve a comprobar el permiso.
    const signal=this.library?this.uploads.signal:this.cancel.signal;
    void this.send(receipt,body,signal,related.map(call=>this.receipts.get(call)??call)).catch(()=>false).then(ok=>{if(!this.cancel.signal.aborted)this.notice(ok?"saved":"missing");});
  }
}
