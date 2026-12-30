import {needsEvidence,packRecording,type Recording,type PrivateState} from "./niza-audio-incident.ts";
import type {Operation} from "./niza-operations.ts";
import {libraryEndpoint,libraryEvent,mainEvent} from "./niza-voice-library.ts";
import {recoveryWave} from "./niza-transcript-recovery.ts";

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

class Segment{
  frames:Int16Array[]=[];
  n=0;voiced=0;silence=0;
  /** Se oyó voz mientras Niza también hablaba: puede traer algo de ella. */
  mixed=false;
  /** Ya pertenece a un turno, aunque después se haya unido a otro tramo. */
  used=false;
  ended=0;
  created=Date.now();
  add(frame:Int16Array,voice:boolean){
    if(this.ended)return;
    if(this.n+frame.length>35*16000){this.ended=Date.now();return;}
    this.frames.push(frame);this.n+=frame.length;
    if(voice){this.voiced+=frame.length;this.silence=0;}
    else this.silence+=frame.length;
    if(this.silence>=11200)this.ended=Date.now();
  }
  // Solo se une el tramo nuevo cuando Live lo atribuye al mismo turno. Conservar
  // al final las últimas palabras de una rectificación, incluso al alcanzar el límite.
  prepend(previous:Segment){
    this.frames=[...previous.frames,...this.frames];
    this.n+=previous.n;this.voiced+=previous.voiced;this.mixed||=previous.mixed;
    while(this.n>35*16000){
      const first=this.frames[0],trim=Math.min(first.length,this.n-35*16000);
      if(trim===first.length)this.frames.shift();else this.frames[0]=first.slice(trim);
      this.n-=trim;
    }
    this.voiced=Math.min(this.n,this.voiced);
  }
  wave(){return this.voiced>=1920?recoveryWave(this.frames,this.n):undefined;}
}
type Question={id:string;offer:string;said:string;audio?:Segment;order?:Segment;origin:string;turn:number};
type Utterance={turn:number;live:string;final:boolean;reference:string;audio:Segment;question?:Question;sent?:boolean;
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
    if(signal.aborted||Date.now()>=grant.until)return false;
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
  private lead=new Int16Array(0);
  private prefix?:Segment;
  // Con el altavoz del teléfono es normal hablar encima de Niza. Solo la biblioteca conserva ese tramo,
  // aparte del aislado: nunca llega al transcriptor ni autoriza nada.
  private over?:Segment;
  private overQuestion?:string;
  private interrupted=false;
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
  private lost?:()=>void;
  private notice:(state:"off"|"saved"|"missing")=>void;
  constructor(until:number,scope:()=>string,question:()=>string|undefined,send:Delivery,notice:IncidentCapture["notice"],library=false,lost?:()=>void){
    this.lost=lost;
    this.library=library;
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
    this.early.clear();this.turns.clear();this.pending=undefined;this.prefix=undefined;this.lead=new Int16Array(0);this.activeQuestion=undefined;this.interrupted=false;this.mic=this.over=undefined;this.skipped.clear();this.targets.clear();this.snapshots.clear();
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
  /** Fin normal de la conversación: entrega lo ya oído. «Detener» descarta lo pendiente. */
  finish(){
    if(this.cancel.signal.aborted)return;
    if(this.library&&this.current()){
      for(const u of this.turns.values())this.flush(u);
      if([...this.early.values()].some(events=>mainEvent(events))){this.lost?.();this.notice("missing");}
    }
    this.stop(true);
  }
  frame(samples:Int16Array,voice:boolean,isolated:boolean){
    if(!this.valid())return;
    if(this.library&&this.overlapped(samples,voice,isolated))return;
    if(!isolated){
      if(this.mic)this.mic.ended||=Date.now();
      this.prefix=undefined;this.lead=new Int16Array(0);this.interrupted=true;
      return;
    }
    if(this.library&&!voice&&(!this.mic||this.mic.ended)){
      const n=Math.min(3840,this.lead.length+samples.length);
      const next=new Int16Array(n),tail=samples.subarray(-n);
      if(n>tail.length)next.set(this.lead.subarray(-(n-tail.length)));
      next.set(tail,n-tail.length);this.lead=next;
    }
    if(voice&&(!this.mic||this.mic.ended)){
      const prev=this.mic;
      this.prefix=this.library&&!this.interrupted&&prev&&prev.silence>=11200&&Date.now()-prev.ended<800&&
        !this.pending&&!this.activeQuestion&&![...this.turns.values()].some(t=>t.audio===prev)?prev:undefined;
      this.interrupted=false;this.mic=new Segment();this.activeQuestion=this.pending?.id;
      if(this.lead.length)this.mic.add(this.lead,false);
      this.lead=new Int16Array(0);
      if(this.pending?.audio)this.pending.audio.ended||=Date.now();
    }
    this.mic?.add(samples,voice);
    if(this.mic?.ended&&Date.now()-this.mic.ended>10000)this.mic=undefined;
  }
  /** Devuelve si el bloque ya quedó en un tramo de la biblioteca. */
  private overlapped(samples:Int16Array,voice:boolean,isolated:boolean){
    if(this.over?.ended&&Date.now()-this.over.ended>10000)this.over=undefined;
    if(isolated){
      // La voz limpia siempre empieza su propio tramo: lo anterior pudo ser el eco de Niza.
      if(voice&&(!this.mic||this.mic.ended)){if(this.over)this.over.ended||=Date.now();if(this.free(this.over))this.over=undefined;}
      else if(this.over&&!this.over.ended)this.over.add(samples,voice);
      return false;
    }
    // Niza contesta encima antes de que termine la frase: seguir el mismo tramo hasta que el profesional calle.
    let open=[this.mic,this.over].find(s=>s&&!s.ended);
    if(!open){
      if(!voice)return false;
      open=this.over=new Segment();this.overQuestion=this.pending?.id;
    }
    open.add(samples,voice);
    if(voice)open.mixed=true;
    else if(open.silence>=3200)open.ended||=Date.now();
    this.prefix=undefined;this.lead=new Int16Array(0);this.interrupted=true;
    return true;
  }
  /** Tramo reciente que ningún turno usa todavía. */
  private free(s?:Segment){
    return s&&!(s.ended&&Date.now()-s.ended>10000)&&!s.used?s:undefined;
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
    this.prefix=undefined;this.lead=new Int16Array(0);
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
      const alone=this.free(this.mic),audio=alone??this.free(this.over);
      if(!audio)return;
      const question=(alone?this.activeQuestion:this.overQuestion)===this.pending?.id?this.pending:undefined;
      // Un texto tardío solo puede recuperar un inicio sin asignar si el intervalo
      // de Live abarca ambos tramos. Nunca usar palabras de otro turno como prueba.
      if(this.prefix&&!question&&!recovered&&Number.isFinite(spanMs)&&spanMs<=35000&&
        spanMs>=(audio.n+this.prefix.n)/16-180)audio.prepend(this.prefix);
      this.prefix=undefined;
      this.pending=undefined;
      u={turn,audio,live:"",reference:"",final:false,question:question&&question.turn+1===turn?question:undefined};
      this.turns.set(turn,u);audio.used=true;
      const early=this.early.get(turn);
      this.early.delete(turn);
      for(const e of early??[])this.observe(e,turn);
      if(this.turns.size>3){
        const free=[...this.turns.keys()].find(id=>id!==turn&&!this.waiting(id));
        const old=free??(this.turns.size>6?this.turns.keys().next().value:undefined);
        if(old!==undefined){this.flush(this.turns.get(old));this.turns.delete(old);}
      }
    }else if(this.library&&!recovered&&!u.final&&!u.reference&&!this.pending&&u.audio.ended&&text!==u.live&&
       this.free(this.over)&&this.over!.created>=u.audio.ended&&[...this.turns.values()].at(-1)===u){
      // La misma frase siguió mientras hablaba Niza.
      this.over!.prepend(u.audio);u.audio=this.over!;u.audio.used=true;
    }else if(!recovered&&!u.final&&!u.reference&&!this.pending&&!this.activeQuestion&&
       this.mic&&this.mic!==u.audio&&text!==u.live&&[...this.turns.values()].at(-1)===u&&
       ![...this.turns.values()].some(t=>t.audio===this.mic)){
      this.mic.prepend(u.audio);
      u.audio=this.mic;u.audio.used=true;
    }
    if(recovered)u.reference=text.slice(0,4000);
    else {u.live=text.slice(0,4000);u.final=final;}
    if(final)u.audio.ended||=Date.now();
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
    if(!this.valid()||turn===undefined||this.skipped.has(turn))return;
    clearTimeout(this.alarms.get(e.id)?.timer);this.alarms.delete(e.id);
    if(this.library&&!this.turns.has(turn)&&e.mode!=="text"&&e.tool!=="audio_route_check"){
      const pending=this.early.get(turn)??[];
      if(pending.length<64)this.early.set(turn,[...pending.filter(x=>x.id!==e.id),e]);
      if(this.early.size>6){this.early.delete(this.early.keys().next().value!);this.lost?.();this.notice("missing");}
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
      clearTimeout(u.timer);u.timer=setTimeout(()=>{if(!this.waiting(turn))this.flush(u);},8000);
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
    const q=u.question,clip=u.audio.wave();
    if(!clip){this.lost?.();this.notice("missing");return;}
    const clips:Recording["clips"]=q?{order:q.order?.wave(),question:q.audio?.wave(),reply:clip}:{order:clip};
    const state=this.snapshots.get(e.id);
    const related=(u.calls??[]).filter(x=>x!==e);
    const links=related.map(({id,flow,at,tool,result})=>({id,flow,at,tool,result}));
    const mixed=[q?.order,u.audio].some(s=>s?.mixed);
    const body=packRecording({...(mixed?{mixed:true as const}:{}),...(links?.length?{links}:{}),...(state?.turn===turn&&Math.abs(state.at-e.at)<=10000?{state}:{}),event:e,model:this.model,live:u.live,final:u.final,reference:u.reference,
      origin:q?.origin??"",question:q?.said??"",offer:q?.offer??""},clips);
    u.sent=true;u.calls=[];
    // En la biblioteca, colgar no corta una entrega ya preparada: el servidor vuelve a comprobar el permiso.
    const signal=this.library?this.uploads.signal:this.cancel.signal;
    void this.send(receipt,body,signal,related.map(call=>this.receipts.get(call)??call)).catch(()=>false).then(ok=>{if(!this.cancel.signal.aborted)this.notice(ok?"saved":"missing");});
  }
}
