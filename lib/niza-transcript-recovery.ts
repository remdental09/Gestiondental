import {normalizeSpokenThousands} from "./budget-spoken-numbers.ts";
/**
 * Respaldo de transcripción por intervención, no por herramienta.
 * El audio permanece en RAM, se corta por voz/silencio y nunca se sube si llegó el final nativo.
 * Sin reproducción de la orden: el destinatario solo puede cerrar el turno ya observado.
 */
export type RecoveryStamp={diagnosticTurn?:number;review?:boolean;budgetMail?:boolean;turn:number;scope:string;partial:string;question?:string};
type Clip={failed?:boolean;recoveredText?:string;fragmentOnly?:boolean;scope:string;question?:string;isolatedAnswer?:RecoveryStamp;frames:Int16Array[];samples:number;voiced:number;lastVoice:number;ended:number;stamp?:RecoveryStamp;deadline?:number;attempt?:{id:string;started:number}};
const RATE=16000, PRE=RATE*.25, QUIET=RATE*.7, MAX=RATE*35, MIN_VOICE=RATE*.12;
const nativeGrace=450, maxAge=4500;
// Solo tras oír la pregunta exacta y observar la salida sin voz local. PRE sigue
// siendo el margen normal en cualquier otro inicio o después de una interrupción.
const ANSWER_GAP=RATE*.1, ANSWER_TAIL=RATE*.45;
type CaptureLoss="capture_early"|"capture_overlap"|"capture_output"|"capture_short"|"capture_limit"|"capture_interrupted"|"capture_turn";
export const recoveryDeadlineMs=8500;
// Espera máxima por una respuesta cortada por otra voz. Al vencer, todo sigue como si no hubiera respaldo.
export const cutAnswerWaitMs=4500;
// Permitir el final nativo tardío incluso si ya terminó el respaldo. No renueva permisos.
export const reviewFinalWaitMs=18000;
const clipWait=(clip:Clip)=>clip.isolatedAnswer||clip.stamp?.review?reviewFinalWaitMs:recoveryDeadlineMs;
export type RecoveryReason="no_speech"|"busy"|"quota"|"timeout"|"cancelled"|"auth"|"invalid"|"provider"|"service"|"http"|"network"|"format"|"incompatible"|"unbound";
export type RecoveryState="requested"|"retry"|"recovered"|"failed"|"discarded"|"fragment";
export type RecoveryDetail={id:string;ms:number;reason?:RecoveryReason};
export class RecoveryError extends Error {readonly reason:RecoveryReason;constructor(reason:RecoveryReason){super(reason);this.reason=reason;}}
const normalized=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
/** El transcriptor no puede contradecir ni omitir las palabras que sí llegaron. */
export function compatibleRecovery(partial:string,full:string){
  // Solo equivalencias completas de miles. Nunca completar el prefijo de una cifra.
  const canonical=(s:string)=>normalized(normalizeSpokenThousands(s)
    .replace(/\b([1-9]\d{0,2})[.](\d{3})\b(?![.]\d)/g,"$1$2")
    .replace(/\b([1-9]\d{0,2})\s+(?:mil|lucas?)\b(?!\s+\d)/g,"$1000"));
  const a=canonical(partial),b=canonical(full);
  if(!a||!b||full.length>600)return false;
  if(b===a||b.startsWith(a+" "))return true;
  // Dos transcriptores pueden escribir el mismo canal de forma distinta.
  // Solo una orden de presupuesto completa, sin añadir destinatarios ni permisos.
  const mail=(words:string)=>words.replace(/\b(?:e mail|email|correo electronico)\b/g,"correo");
  if(/\bpresupuesto\b/.test(a)&&/\bcorreo\b/.test(mail(a))&&mail(a)===mail(b)&&
     !/[¿?]/.test(partial+full))return true;
  // El corte dentro del verbo no permite completar cifras, nombres ni un «sí».
  const stem=a.split(" ").at(-1)!;
  if(stem.length>=5&&b.startsWith(a)){
    const word=b.slice(a.length-stem.length).split(" ")[0];
    if(/^(?:presupuestos?|arancel(?:es)?|prestacion(?:es)?|evolucion(?:es)?|borrador(?:es)?|correo|guarda(?:r|lo|la|me|melo|mela)?|envia(?:r|lo|la|me|melo|mela|selo|sela)?|agrega(?:r|lo|la)?)$/.test(word))return true;
  }
  if(!/^(?:des)?bloqu(?:e)?$/.test(stem)||!b.startsWith(a))return false;
  return /^(?:des)?bloque(?:a|ar|es|alo|ala|ame|amelo|amela)$/.test(b.slice(a.length-stem.length).split(" ")[0]);
}
// A continuation of an ordinary dictation is not a new permission. An isolated
// affirmative or the beginning of a correction must be resolved as a new input.
function extendsOrdinaryPartial(previous:string,next:string){
  const a=normalized(previous),b=normalized(next);
  return !!a&&a!=="si"&&a!=="s"&&b.startsWith(a+" ")&&
    !/^(?:no|pero|esper\w*|corrig\w*|cambi\w*|mejor|deten\w*|cancel\w*)\b/.test(b.slice(a.length+1));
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
  android?:boolean;
  incompatible?:(stamp:RecoveryStamp,text:string)=>void;
  captureLoss?:(stage:CaptureLoss)=>void;
  stamp:()=>RecoveryStamp|null;
  // Solo una pregunta activa. Un segmento iniciado antes de ofrecerla nunca puede contestarla.
  question?:()=>string|undefined;
  isolatedAnswer?:()=>RecoveryStamp|null;
  scope:()=>string;
  now:()=>number;
  valid:()=>boolean;
  transcribe:(wav:Blob,ms:number,signal:AbortSignal,onBusy?:()=>void)=>Promise<string>;
  accept:(stamp:RecoveryStamp,text:string)=>boolean;
  /** Texto incompleto para revisión local. No es una orden ni una confirmación. */
  fragment?:(stamp:RecoveryStamp,text:string)=>void;
  observe:(state:RecoveryState,detail?:RecoveryDetail)=>void;
  newVoice:()=>void;
  /** Respuesta a una pregunta pendiente que no calza letra por letra con lo parcial. */
  sameAnswer?:(partial:string,full:string)=>boolean;
  unverifiedVoice?:()=>void;
  observeOverlap?:(state:"observed"|"preserved"|"discarded")=>void;
  suspendAuthority:()=>void;
  /** Lo que decía una respuesta cuyo respaldo cortó otra voz. Solo sirve para retirar el permiso; nunca lo concede. */
  cutAnswer?:(answer:{question:string;turn:number},text:string)=>void;
};
/** Un solo segmento candidato, sin cola, sin almacenamiento y una sola solicitud por segmento. */
export class TranscriptRecovery {
  private clip?:Clip;
  private answerSequence=0;
  private lastClip?:{question:string;sequence:number};
  answerAttempt(question:string){return this.lastClip?.question===question?this.lastClip.sequence:undefined;}
  private early?:{stamp:RecoveryStamp;at:number};
  private pre:Int16Array[]=[];
  private preSamples=0;
  private quietSamples=0;
  private armed?:RecoveryStamp;
  private overlap=false;
  private loss?:{question:string;stage:CaptureLoss};
  private lost(stage:CaptureLoss){
    const question=this.clip?.question??this.env.question?.();
    if(question)this.loss={question,stage};
    if(this.clip?.stamp)this.env.captureLoss?.(stage);
  }
  // Solo códigos cerrados. Nunca adjuntar audio, palabras ni el identificador de pregunta.
  captureStage(question?:string){
    if(!question||this.env.question?.()!==question)return "capture_unbound";
    const c=this.clip;
    if(c?.question===question){
      if(c.attempt)return "capture_requested";
      if(!c.ended)return "capture_open";
      return c.stamp?"capture_waiting":"capture_unbound";
    }
    return this.loss?.question===question?this.loss.stage:"capture_missing";
  }
  private blocked=true; // empezar en mitad de una frase no habilita un guardado
  private requested=false;
  private lastPartial=0;
  private pending?:AbortController;
  private finished=false;
  // Cualquier orden ya cerrada, no solo la de agenda: la copia exacta de la voz de Niza no la revoca. Nunca una respuesta
  // a una pregunta ni un «sí» o «no» suelto, que pueden contestar algo distinto.
  orderCaptured(){
    const c=this.clip;
    return !!(c?.ended&&c.stamp&&!c.question&&!c.stamp.review&&!c.fragmentOnly&&
      c.scope===this.env.scope()&&!/^(?:s|si|no|ok|dale|confirmo|autorizo|adelante|espera|detente|cancela|mejor no)(?: |$)/.test(normalized(c.recoveredText??c.stamp.partial)));
  }
  private priorTurn?:number;
  private cut?:{clip:Clip;scope:string;until:number;controller:AbortController};
  private ambiguous=false;
  private env:RecoveryEnv;
  constructor(env:RecoveryEnv){this.env=env;}
  private observe(c:Clip,state:RecoveryState,reason?:RecoveryReason){
    const attempt=c.attempt;if(!attempt)return;
    this.env.observe(state,{id:attempt.id,ms:Math.max(0,Math.round(this.env.now()-attempt.started)),reason});
  }
  // Otra voz corta el respaldo de una respuesta («Sí, no guardes» que Live entregó como «Sí»). Lo ya grabado, siempre
  // anterior a esa voz, se termina de transcribir solo para saber si negaba. Pierde toda autoridad para aceptar.
  private keepCut(){
    const c=this.clip,now=this.env.now(),stamp=c?.stamp??c?.isolatedAnswer;
    if(!this.env.cutAnswer||!c?.question||!stamp||this.finished||c.voiced<MIN_VOICE||this.cut||
       !this.env.valid()||c.scope!==this.env.scope()||c.question!==this.env.question?.())return false;
    const inFlight=this.pending,controller=inFlight??new AbortController();
    const cut={clip:c,scope:c.scope,until:now+cutAnswerWaitMs,controller};
    this.cut=cut;
    if(!inFlight){
      const wave=recoveryWave(c.frames,c.samples);
      const timeout=setTimeout(()=>controller.abort(),cutAnswerWaitMs);
      void this.env.transcribe(wave,Math.round(c.samples/RATE*1000),controller.signal)
        .then(text=>this.hearCut(c,stamp,text),()=>undefined)
        .finally(()=>{clearTimeout(timeout);if(this.cut===cut)this.cut=undefined;});
    }
    return true;
  }
  private hearCut(c:Clip,stamp:RecoveryStamp,text:string){
    const cut=this.cut;
    if(cut?.clip!==c)return;
    this.cut=undefined;
    if(!c.question||cut.controller.signal.aborted||!this.env.valid()||cut.scope!==this.env.scope()||text.length>600)return;
    // El plazo limita la espera, no el «no»: si llega tarde y aún no se escribió, igual detiene. Nunca autoriza.
    // Sin palabras de Live, el turno de la respuesta es el siguiente al de la pregunta.
    this.env.cutAnswer?.({question:c.question,turn:stamp.partial?stamp.turn:stamp.turn+1},text);
  }
  private dropCut(){this.cut?.controller.abort();this.cut=undefined;}
  /** Falta saber si la respuesta que otra voz cortó era una negativa. */
  hearingCut(){return !!this.cut&&this.env.now()<this.cut.until&&this.env.valid()&&this.cut.scope===this.env.scope();}
  private erase(keep=false){
    if(this.clip?.attempt&&this.pending&&!this.finished)this.observe(this.clip,"discarded","cancelled");
    if(!keep||!this.keepCut())this.pending?.abort();
    this.pending=undefined;
    this.clip=undefined;this.early=undefined;this.pre=[];this.preSamples=0;this.lastPartial=0;this.requested=false;
    this.finished=false;
  }
  cancel(keep=false){this.armed=undefined;this.erase(keep);this.blocked=true;this.quietSamples=0;this.priorTurn=undefined;this.ambiguous=false;}
  interrupt(stage:CaptureLoss="capture_interrupted"){if(this.clip||stage!=="capture_interrupted")this.lost(stage);this.env.suspendAuthority();this.cancel(true);}
  // Un evento final real tiene prioridad, incluso si el respaldo ya se estaba enviando.
  nativeFinal(hasWords=true){if(hasWords)this.cancel();}
  speechStart(){
    if(!this.early?.stamp.question)this.early=undefined;
    const c=this.clip;
    // Tras un fallo ya hubo silencio. No exigir otros 250 ms de silencio justo
    // cuando Live anuncia voz. frame/partial aún exigen un turno nuevo distinto.
    if(c?.failed&&this.finished&&c.ended&&!this.blocked&&this.quietSamples>=PRE&&
       c.stamp&&!c.question&&!c.stamp.review&&!this.env.question?.()&&
       this.env.valid()&&c.scope===this.env.scope())return;
    if(c?.stamp){this.lost("capture_turn");this.cancel(true);}
  }
  private ordinary(c:Clip){
    const s=c.stamp;
    return !!s&&!s.question&&!s.review&&!c.question&&!this.env.question?.()&&this.same(c,s)&&
      !/^(?:s|si|no|ok|dale|confirmo|autorizo|adelante|espera|detente|cancela|mejor no)(?: |$)/.test(normalized(s.partial));
  }
  private sealed(){
    const c=this.clip;
    if(!c?.ended||this.finished||c.scope!==this.env.scope())return false;
    return c.question?!!(c.stamp||c.isolatedAnswer)&&c.question===this.env.question?.():this.ordinary(c);
  }
  private seal(c:Clip,now:number){
    if(c.voiced<MIN_VOICE){this.lost("capture_short");this.cancel();return;}
    c.ended=now;
    if(c.stamp)c.deadline??=now+clipWait(c);
    if(c.question&&(c.stamp||c.isolatedAnswer))this.lastClip={question:c.question,sequence:++this.answerSequence};
  }
  // Invalida un turno anterior ante cambios de ficha, sesión, pausa, entrevista ajena o audio interrumpido.
  frame(samples:Int16Array,voice:boolean,isolated:boolean,knownOutput=true){
    const now=this.env.now(),scope=this.env.scope();
    if(this.cut&&(!this.env.valid()||this.cut.scope!==scope))this.dropCut();
    if(!this.env.valid()){this.interrupt();return;}
    if(!isolated&&!knownOutput){
      if(voice&&!this.overlap)try{this.env.observeOverlap?.(this.clip&&!this.finished?"discarded":"observed");}catch{/* Solo diagnóstico. */}
      if(voice)this.env.unverifiedVoice?.();
      this.interrupt();this.overlap=true;return;
    }
    if(this.finished&&this.clip&&!this.clip.question&&this.env.question?.())this.erase();
    if(!isolated){
      // Cerrar ANTES de procesar el bloque mixto. Ninguna muestra de salida entra en el WAV.
      this.pre=[];this.preSamples=0;this.blocked=true;this.quietSamples=0;
      const c=this.clip;
      if(c&&!c.ended&&c.voiced>=MIN_VOICE&&this.ordinary(c)){
        const tail=c.samples-c.lastVoice;
        if(tail>=ANSWER_TAIL||this.env.fragment){
          c.fragmentOnly=tail<ANSWER_TAIL;
          this.seal(c,now+(QUIET-tail)*1000/RATE);
        }
      }
      if(voice){
        if(!this.overlap)try{this.env.observeOverlap?.(this.sealed()?"preserved":c&&!this.finished?"discarded":"observed");}catch{/* Solo diagnóstico. */}
        this.overlap=true;this.env.unverifiedVoice?.();
        // La frase ya se grabó completa: que Niza empiece a hablar, o su eco, no obliga a botarla.
        if(this.sealed()){this.tick();return;}
        // Si la transcripción terminó mientras seguía sonando Niza, conservar
        // las palabras para revisión, pero retirar la autoridad ante voz dudosa.
        if(c?.recoveredText&&c.stamp&&c.scope===scope){
          try{this.env.fragment?.(c.stamp,c.recoveredText);}finally{this.interrupt("capture_overlap");}
          return;
        }
        this.interrupt("capture_overlap");return;
      }
      // La salida puede volver justo antes del cierre ordinario. Un tramo de
      // respuesta ya silencioso queda sellado sin copiar ni una muestra remota.
      // Se mantiene toda la espera y una voz nueva sigue cancelando el rescate.
      if(c&&!c.ended){
        const tail=c.samples-c.lastVoice;
        if(c.question&&c.stamp&&c.question===this.env.question?.()&&c.scope===scope&&tail>=ANSWER_TAIL){
          this.seal(c,now+(QUIET-tail)*1000/RATE);
        }else{this.lost("capture_output");this.cancel(true);}
      }else if(!c)this.cancel();
      this.armed=this.overlap?undefined:this.env.isolatedAnswer?.()??undefined;
      this.tick();
      return;
    }
    if(this.clip&&(this.clip.scope!==scope||this.clip.question&&this.clip.question!==this.env.question?.()))this.cancel();
    if(!voice){
      this.quietSamples+=samples.length;
      if(this.quietSamples>=PRE){this.blocked=false;this.overlap=false;this.armed=undefined;}
    }else if(this.blocked){
      const armed=this.armed;
      if(!armed||this.quietSamples<ANSWER_GAP||armed.scope!==scope||armed.question!==this.env.question?.()){
        // Aunque la voz nueva sea inutilizable, puede estar rectificando
        // una respuesta ya sellada. Tampoco debe sobrevivir el botón anterior.
        this.overlap=true;this.env.unverifiedVoice?.();this.interrupt("capture_early");return;
      }
      this.blocked=false;
    }
    if(voice&&(!this.clip||this.clip.ended)){
      // Si llega otra intervención mientras se transcribe la anterior, abortar; nunca arrastrar su "sí".
      if(this.clip){
        this.priorTurn=this.clip.stamp?.turn;
        this.ambiguous=true;
        this.erase(true);
      }
      const fast=!!this.armed;this.armed=undefined;this.loss=undefined;
      this.env.newVoice();
      const question=this.env.question?.();
      // Para inicios rápidos también exigir palabras del proveedor en ese turno.
      // 86cf12b9. El correo puede aprovechar el inicio rápido tras la pregunta
      // exacta. A diferencia del dictado, necesita palabras de Live en este turno.
      const isolatedAnswer=!fast&&question&&!this.ambiguous?this.env.isolatedAnswer?.():undefined;
      this.clip={scope,question,isolatedAnswer:isolatedAnswer?.budgetMail?undefined:isolatedAnswer??undefined,frames:[...this.pre],samples:this.preSamples,voiced:0,lastVoice:0,ended:0};
      const early=this.early;this.early=undefined;
      if(early&&early.stamp.question===question&&early.stamp.scope===scope){
        const current=this.env.stamp();
        const sameOrder=!this.ambiguous&&current?.turn===early.stamp.turn&&
          current.partial===early.stamp.partial&&current.scope===scope&&!current.question;
        if(question?now-early.at<=300:sameOrder&&now-early.at<=150)this.partial(early.stamp,true);
      }
      this.pre=[];this.preSamples=0;
    }
    if(voice)this.quietSamples=0;
    if(this.clip&&!this.clip.ended){
      const c=this.clip;
      c.frames.push(samples);c.samples+=samples.length;
      if(voice){c.voiced+=samples.length;c.lastVoice=c.samples;}
      if(c.samples>MAX){this.lost("capture_limit");this.cancel();return;}
      if(c.samples-c.lastVoice>=QUIET)this.seal(c,now);
    }else if(!voice){
      this.pre.push(samples);this.preSamples+=samples.length;
      while(this.preSamples>PRE&&this.pre.length){this.preSamples-=this.pre.shift()!.length;}
    }
    this.tick();
  }
  /** Solo se vincula después de que el coordinador acepte palabras reales del proveedor. */
  partial(stamp:RecoveryStamp,newTurn=false){
    const c=this.clip,now=this.env.now();
    // El navegador puede entregar el primer delta antes del primer bloque de Web Audio.
    if(!c&&!stamp.question&&!this.env.question?.()&&!this.blocked&&
       !this.ambiguous&&this.env.valid()&&this.env.scope()===stamp.scope&&normalized(stamp.partial)){
      // Un delta adelantado no autoriza una nueva orden ni se renueva con cada letra.
      if(!this.early||this.early.stamp.turn!==stamp.turn)this.early={stamp:{...stamp},at:now};
      else this.early.stamp={...stamp};
      return;
    }
    if(!c&&stamp.question&&(!this.blocked||this.armed?.question===stamp.question&&this.quietSamples>=ANSWER_GAP)&&this.env.valid()&&stamp.question===this.env.question?.()){
      this.early={stamp:{...stamp},at:now};return;
    }
    if(!c||c.question!==stamp.question||!this.env.valid()||c.scope!==stamp.scope||!normalized(stamp.partial)||c.ended&&now-c.ended>maxAge)return;
    if(this.ambiguous){
      if(!newTurn||this.priorTurn===undefined||this.priorTurn===stamp.turn){this.cancel();return;}
      this.ambiguous=false;this.priorTurn=undefined;
    }
    if(c.stamp&&c.stamp.turn!==stamp.turn){this.cancel(true);return;}
    if(this.requested){
      // El proveedor aún puede completar «s…» mientras el respaldo del mismo
      // segmento se transcribe. Cotejar el audio con TODAS las palabras nuevas,
      // incluida una rectificación, sin renovar el plazo ni pedir otro respaldo.
      if(this.pending&&!newTurn&&stamp.budgetMail&&c.stamp?.budgetMail&&c.question&&
         c.stamp.turn===stamp.turn&&stamp.partial.startsWith(c.stamp.partial)&&this.same(c,stamp)){
        c.stamp.partial=stamp.partial;
        return;
      }
      // El cierre asíncrono conserva esta misma copia. Exigir el prefijo más reciente
      // al aceptar el audio, sin lanzar otra petición ni cambiar una confirmación.
      if(this.pending&&!newTurn&&c.stamp&&!stamp.question&&!stamp.review&&!c.stamp.review&&
         extendsOrdinaryPartial(c.stamp.partial,stamp.partial)&&this.same(c,stamp)){
        c.stamp.partial=stamp.partial;
        return;
      }
      if(c.stamp?.partial!==stamp.partial){this.lost("capture_turn");this.cancel();}
      return;
    }
    c.stamp={...stamp};
    if(c.ended)c.deadline??=now+clipWait(c);
    this.lastPartial=now;this.tick();
  }
  private rejectTranscript(c:Clip,stamp:RecoveryStamp,text:string){
    try{this.env.incompatible?.(stamp,text);}catch{/* El diagnóstico no decide la orden. */}
    this.observe(c,"discarded","incompatible");
  }
  private same(c:Clip,stamp:RecoveryStamp){
    const current=stamp.partial?this.env.stamp():this.env.isolatedAnswer?.();
    return this.clip===c&&this.env.valid()&&this.env.scope()===stamp.scope&&
      current?.turn===stamp.turn&&current.scope===stamp.scope&&current.partial===stamp.partial&&
      c.question===current.question&&(!c.question||c.question===this.env.question?.());
  }
  tick(){
    const c=this.clip,now=this.env.now();
    if(!this.env.valid()||c&&c.scope!==this.env.scope()){this.interrupt();return;}
    if(!c)return;
    if(c.deadline&&now>=c.deadline&&!this.finished){
      this.observe(c,"failed","timeout");this.finished=true;
      if(c.ended&&this.pending){
        c.failed=true;this.pending.abort();this.pending=undefined;
      }else this.cancel();
      return;
    }
    if(!c.ended||this.requested)return;
    if(now-c.ended>maxAge){this.cancel();return;}
    if(now-Math.max(c.ended,this.lastPartial)<nativeGrace)return;
    if(!c.stamp&&c.isolatedAnswer&&c.samples<=RATE*8){
      c.stamp=c.isolatedAnswer;c.deadline=now+clipWait(c);
    }
    if(!c.stamp||this.hearingCut())return; // Una transcripción a la vez.
    const stamp=c.stamp;
    if(!this.same(c,stamp)){this.lost("capture_turn");this.cancel();return;}
    this.requested=true;
    const controller=new AbortController();this.pending=controller;
    c.attempt={id:crypto.randomUUID(),started:now};
    const wave=recoveryWave(c.frames,c.samples);c.frames=[];this.pre=[];this.preSamples=0;
    this.observe(c,"requested");
    const timeout=setTimeout(()=>controller.abort(),Math.max(1,(c.deadline??now)-now));
    void (async()=>{
      try{
        const text=await this.env.transcribe(wave,Math.round(c.samples/RATE*1000),controller.signal,()=>{if(this.same(c,stamp)&&!controller.signal.aborted)this.observe(c,"retry","busy");});
        // Al reanudar una pestaña, la promesa puede resolverse antes que el temporizador.
        if(controller.signal.aborted||c.deadline!==undefined&&this.env.now()>=c.deadline)
          throw new RecoveryError("timeout");
        if(this.cut?.clip===c){this.hearCut(c,stamp,text);return;}
        if(!this.same(c,stamp))return;
        if(c.fragmentOnly){
          if(!compatibleRecovery(stamp.partial,text)){this.rejectTranscript(c,stamp,text);return;}
          this.env.fragment?.(stamp,text);
          this.observe(c,"fragment");
          return;
        }
        // Live puede dividir incluso el primer «sí». Solo se admite esa división para
        // una respuesta aislada vinculada al permiso desde el primer fotograma de audio.
        const splitYes=!!stamp.question&&normalized(stamp.partial)==="s"&&/^si(?: |$)/.test(normalized(text))&&text.length<=600;
        const isolated=stamp===c.isolatedAnswer&&!stamp.partial&&!!stamp.question&&text.trim().length>0&&text.length<=120;
        const answer=!!stamp.question&&text.length<=600&&this.env.sameAnswer?.(stamp.partial,text)===true;
        const ordinary=this.ordinary(c);
        if(!(isolated||compatibleRecovery(stamp.partial,text)||splitYes||answer)){
          // Un respaldo incompatible jamás concede autorización. Permite
          // retirar la de la misma pregunta aunque el comienzo difiera.
          if(stamp.question&&text.length<=600)this.env.cutAnswer?.({question:stamp.question,turn:stamp.turn},text);
          this.rejectTranscript(c,stamp,text);return;
        }
        if(!this.env.accept(stamp,text)){this.observe(c,"discarded","unbound");return;}
        if(ordinary)c.recoveredText=text;
        this.observe(c,"recovered");
      }catch(error){
        if(this.clip===c&&!this.finished){
          c.failed=true;
          this.observe(c,"failed",controller.signal.aborted?"timeout":error instanceof RecoveryError?error.reason:"network");
        }
      }
      finally{
        clearTimeout(timeout);
        if(this.cut?.clip===c)this.cut=undefined;
        if(this.clip===c){this.finished=true;this.pending=undefined;c.frames=[];}
      }
    })();
  }
  /** Compartida por herramientas de todos los motores; no relanza ninguna llamada. */
  receiving(question:string){
    return !!this.clip&&this.clip.question===question&&!!this.clip.isolatedAnswer&&!this.finished&&this.env.valid();
  }
  has(turn:number){return !!this.clip?.stamp&&!this.clip.fragmentOnly&&this.clip.stamp.turn===turn&&!this.finished&&(!this.clip.deadline||this.env.now()<this.clip.deadline)&&this.env.valid();}
  async wait(turn:number,stillCurrent:()=>boolean){
    const clip=this.clip;
    // El reloj de la espera empieza al cerrar el audio o al llegar la primera
    // herramienta que depende de él. Ningún delta ni otra llamada lo renuevan.
    if(clip?.stamp?.turn===turn)clip.deadline??=this.env.now()+clipWait(clip);
    while(this.clip===clip&&this.has(turn)&&stillCurrent()){
      this.tick();await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
}

function monoFrame(input:AudioBuffer){
  const data=input.getChannelData(0),factor=input.sampleRate/RATE,n=Math.floor(data.length/factor);
  const pcm=new Int16Array(n);let power=0;
  for(let i=0;i<n;i++){const a=Math.floor(i*factor),b=Math.min(data.length,Math.max(a+1,Math.floor((i+1)*factor)));let x=0;for(let j=a;j<b;j++)x+=data[j];x/=(b-a);power+=x*x;pcm[i]=Math.round(Math.max(-1,Math.min(1,x))*32767);}
  return {pcm,voice:power/n>0.0001};
}

// Solo una copia acústica de la salida ya reproducida. El residuo de la
// ventana completa debe ser inferior al umbral de voz incluso con desfase.
// Nunca se resta audio para transcribirlo ni se conserva más de 160 ms.
export class OutputEcho {
  private tail=new Float32Array(0);
  clear(){this.tail=new Float32Array(0);}
  sample(mic:Float32Array,remote:Float32Array,rate:number){
    if(mic.length!==remote.length||mic.length<256||!Number.isFinite(rate)||rate<8000||rate>192000){
      this.clear();return false;
    }
    const n=mic.length,history=this.tail.length;
    const out=new Float32Array(history+n);
    out.set(this.tail);out.set(remote,history);
    this.tail=out.slice(-Math.round(rate*.16));
    let power=0,dc=0;
    for(const x of mic){power+=x*x;dc+=x;}
    if((power-dc*dc/n)/n<=.0001)return false;
    // Descartar retardos imposibles con ocho muestras antes de comparar
    // toda la ventana. Ante duda el micrófono se trata como voz nueva.
    const stride=Math.floor(n/8);
    for(let i=history;i>=0;i--){
      let dot=0,energy=0,local=0;
      for(let j=0;j<n;j+=stride){
        const x=out[i+j],y=mic[j];dot+=x*y;energy+=x*x;local+=y*y;
      }
      if(local<.00001||energy===0||dot<=0||dot*dot<.98*energy*local)continue;
      dot=energy=0;
      for(let j=0;j<n;j++){const x=out[i+j];dot+=x*mic[j];energy+=x*x;}
      if(energy/n>.00006&&dot>0&&dot<=energy*1.2&&power-dot*dot/energy<Math.min(power*.002,n*.000002))return true;
    }
    return false;
  }
}

/** Captura mono efímera desde la misma pista ya autorizada para Live. Salida siempre muda. */
export function attachTranscriptRecovery(ctx:AudioContext,read:()=>{mic:MediaStream|null;remote:MediaStream|null;valid:boolean;quiet:boolean;outputOnly?:boolean},recovery:TranscriptRecovery,review?:Pick<import("./niza-audio-capture.ts").IncidentCapture,"frame"|"remote">&{disconnect?:(outputOnly?:boolean)=>void}){
  let source:MediaStreamAudioSourceNode|undefined,remoteSource:MediaStreamAudioSourceNode|undefined;
  let processor:ScriptProcessorNode|undefined,mute:GainNode|undefined,mic:MediaStream|null=null,remote:MediaStream|null=null,analyser:AnalyserNode|undefined;
  let remoteSamples:Float32Array<ArrayBuffer>|undefined;
  let channels:ChannelMergerNode|undefined;
  let closed=false;
  let output:ScriptProcessorNode|undefined;
  const echo=new OutputEcho();
  const reviewEcho=review?new OutputEcho():undefined;
  const disconnected=(only=false)=>{try{review?.disconnect?.(only);}catch{/* Observador opcional. */}};
  const disconnect=()=>{if(mic)disconnected();echo.clear();reviewEcho?.clear();channels?.disconnect();channels=undefined;if(output){output.onaudioprocess=null;output.disconnect();output=undefined;}source?.disconnect();if(processor)processor.onaudioprocess=null;processor?.disconnect();mute?.disconnect();remoteSource?.disconnect();source=processor=remoteSource=analyser=mute=undefined;mic=remote=null;remoteSamples=undefined;recovery.interrupt();};
  const activeTrack=(stream:MediaStream|null)=>stream?.getAudioTracks().some(t=>t.enabled&&!t.muted&&t.readyState==="live");
  // Android en media dúplex silencia la entrada deliberadamente cuando
  // habla Niza. El grafo remoto sigue vivo, sin leer el micro deshabilitado.
  const listeningToOutput=(s:ReturnType<typeof read>)=>!!(s.outputOnly&&review&&!s.quiet&&
    !document.hidden&&ctx.state==="running"&&s.mic===mic&&s.remote===remote&&activeTrack(remote));
  const sync=()=>{
    if(closed)return;
    const s=read();
    if(listeningToOutput(s)){disconnected(true);recovery.interrupt();return;}
    if(!s.valid||ctx.state!=="running"||!activeTrack(s.mic)){disconnect();return;}
    if(s.mic!==mic||s.remote!==remote){
      disconnect();mic=s.mic;remote=s.remote;
      try{
        source=ctx.createMediaStreamSource(mic!);
        // Alinear la ventana del micrófono con la del analizador remoto.
        // A 44,1 kHz dos bloques de 2048 apenas dan 93 ms y pueden ocultar
        // una pausa real de 170 ms. Más resolución conserva el margen exigido.
        const windowSamples=1024;
        // Un analizador lee la salida al ejecutar el callback, que puede llegar tarde.
        // Con dos canales separados se compara la misma ventana, incluso bajo carga.
        if(remote&&!s.quiet&&typeof ctx.createChannelMerger==="function")channels=ctx.createChannelMerger(2);
        processor=ctx.createScriptProcessor(windowSamples,channels?2:1,1);
        mute=ctx.createGain();mute.gain.value=0;
        processor.connect(mute);mute.connect(ctx.destination);
        if(channels&&remote){
          remoteSource=ctx.createMediaStreamSource(remote);
          source.connect(channels,0,0);remoteSource.connect(channels,0,1);channels.connect(processor);
        }else source.connect(processor);
        if(!channels&&remote&&!s.quiet){remoteSource=ctx.createMediaStreamSource(remote);analyser=ctx.createAnalyser();analyser.fftSize=windowSamples;remoteSource.connect(analyser);remoteSamples=new Float32Array(analyser.fftSize);}
        if(review&&remoteSource)try{
          output=ctx.createScriptProcessor(2048,1,1);
          remoteSource.connect(output);output.connect(mute);
          output.onaudioprocess=e=>{
            try{
              const current=read();
              if(!current.valid&&!listeningToOutput(current)||current.remote!==remote||!activeTrack(remote))return;
              const {pcm,voice}=monoFrame(e.inputBuffer);
              review.remote(pcm,voice);
            }catch{/* Un fallo de diagnóstico no interrumpe Live. */}
          };
        }catch{/* La salida de Niza no está disponible. */}
        processor.onaudioprocess=e=>{
          const current=read();
          if(listeningToOutput(current)){disconnected(true);return;}
          if(!current.valid||!activeTrack(current.mic)||current.mic!==mic||current.remote!==remote){disconnected();recovery.interrupt();return;}
          // No se recupera audio mezclado con la voz de Niza ni cuando se desconoce su salida.
          let isolated=current.quiet;
          const knownOutput=!!(activeTrack(remote)&&(channels?e.inputBuffer.numberOfChannels===2:analyser&&remoteSamples));
          if(channels&&knownOutput){
            const samples=e.inputBuffer.getChannelData(1);
            let sum=0;for(const x of samples)sum+=x*x;
            isolated=sum/samples.length<0.00006;
          }else if(analyser&&remoteSamples&&knownOutput){
            analyser.getFloatTimeDomainData(remoteSamples);let sum=0;for(const x of remoteSamples)sum+=x*x;
            isolated=sum/remoteSamples.length<0.00006;
          }
          const {pcm,voice}=monoFrame(e.inputBuffer);
          let outputOnly=false;
          if(channels&&knownOutput&&!isolated&&recovery.orderCaptured?.())
            outputOnly=echo.sample(e.inputBuffer.getChannelData(0),e.inputBuffer.getChannelData(1),e.inputBuffer.sampleRate);
          else echo.clear();
          // El bloque remoto sigue marcado como no aislado. Nunca entra en el WAV.
          recovery.frame(pcm,voice&&!outputOnly,isolated,knownOutput);
          try{
            // La señal simultánea nunca se reinyecta a recuperación ni autoriza acciones.
            let echoOnly=false;
            if(reviewEcho&&channels&&knownOutput&&!isolated){
              echoOnly=reviewEcho.sample(e.inputBuffer.getChannelData(0),e.inputBuffer.getChannelData(1),e.inputBuffer.sampleRate);
            }else reviewEcho?.clear();
            // El eco previamente identificado no debe marcar como cortada
            // la grabación que ya terminó en silencio. El bloque sigue sin
            // aislarse, nunca entra al WAV ni cambia la validación de un sí.
            const localVoice=voice&&!outputOnly&&!echoOnly;
            review?.frame(pcm,localVoice,isolated,localVoice&&!isolated&&!!reviewEcho&&!!channels&&knownOutput);
          }catch{/* Solo observación. */}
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

export async function transcribeRecovery(wav:Blob,ms:number,signal:AbortSignal,onBusy?:()=>void){
  const requestId=crypto.randomUUID();let sent=false;
  const cancel=()=>{
    if(!sent)return;
    // Do not use the aborted upload signal for cancellation. This request carries only an opaque ID.
    void fetch(`/api/audio-transcription?recoveryId=${requestId}`,{method:"DELETE",keepalive:true}).catch(()=>undefined);
  };
  const alive=()=>{if(signal.aborted)throw new RecoveryError("cancelled");};
  const briefWait=()=>new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(new RecoveryError("cancelled"));return;}
    const abort=()=>{clearTimeout(timer);reject(new RecoveryError("cancelled"));};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve();},300);
    signal.addEventListener("abort",abort,{once:true});
  });
  // Only an explicitly unacquired lease may be retried. Never retry a timeout, an unknown HTTP
  // failure, a quota rejection or a transcription that may already have reached the provider.
  signal.addEventListener("abort",cancel,{once:true});
  try{for(let attempt=0;attempt<2;attempt++){
    alive();
    const form=new FormData();form.set("audio",wav,"turno.wav");form.set("durationMs",String(ms));form.set("purpose","niza_recovery");form.set("recoveryId",requestId);
    let res:Response;
    try{sent=true;res=await fetch("/api/audio-transcription",{method:"POST",body:form,signal});}
    catch{throw new RecoveryError(signal.aborted?"cancelled":"network");}
    alive();
    let result:{text?:unknown;code?:unknown;limiteIa?:unknown};
    try{const parsed=await res.json();result=parsed&&typeof parsed==="object"?parsed:{};}
    catch{result={};}
    alive();
    if(res.ok){if(typeof result.text!=="string"||!result.text.trim())throw new RecoveryError("format");return result.text;}
    if(res.status===422&&result.code==="audio_no_speech")throw new RecoveryError("no_speech");
    if(res.status===429&&result.code==="audio_busy"){
      if(attempt===0){onBusy?.();await briefWait();continue;}
      throw new RecoveryError("busy");
    }
    throw new RecoveryError(res.status===429&&result.limiteIa===true?"quota":res.status===408?"timeout":res.status===499?"cancelled":
      res.status===401||res.status===403?"auth":[400,413,415].includes(res.status)?"invalid":res.status===502?"provider":res.status===503?"service":"http");
  }
  throw new RecoveryError("busy");
  }finally{signal.removeEventListener("abort",cancel);}
}
