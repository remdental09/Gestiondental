/**
 * Turno de voz del profesional. Un ruido (o el eco de Niza) abre `speech_started` sin palabras: no debe borrar la
 * orden ya transcrita ni cambiar de turno, porque la herramienta que Niza llama espera ESA orden. El turno nuevo
 * empieza solo cuando llegan palabras de verdad.
 */
import { directDraftView } from "./live-show-phrase.ts";

export type TurnState = { turn: number; final: boolean; text: string; fresh: boolean };

/** Solo lectura. No finaliza el turno ni autoriza guardar, descartar, imprimir o enviar. */
export function settledDraftView(text: string, endedAt: number, lastInput: number, now: number): boolean {
  if (!endedAt || !lastInput || now - Math.max(endedAt, lastInput) < 1200 || now - endedAt > 10000) return false;
  return directDraftView(text);
}

const hasWords = (value: string) => /[\p{L}\p{N}]/u.test(value);
/** Solo un final nuevo con palabras puede responder una pregunta posterior. */
export function isNewFinalTranscript(s:TurnState,said:string):boolean {
  return hasWords(said)&&(s.fresh||!s.final||said.slice(-600)!==s.text);
}

/** La primera señal de inicio de cada ítem no cambia ante reenvíos o ruido. */
export class VoiceItemOrigins {
  private starts=new Map<string,number>();
  record(id:string,sequence:number):void { if(id&&!this.starts.has(id))this.starts.set(id,sequence); }
  get(id:string):number|null { return this.starts.get(id)??null; }
}
/** Palabras que llegan tras una frase ya final (o con voz nueva sin resolver) son una orden nueva, no la continuación de la anterior. */
const begin = (s: TurnState): TurnState => s.fresh || s.final ? { turn: s.turn + 1, final: false, text: "", fresh: false } : s;

export function onSpeechStarted(s: TurnState): TurnState { return { ...s, fresh: true }; }

/** La voz nueva no trajo palabras a tiempo (ruido o eco sin transcripción): la orden vigente vuelve a valer. */
export function onNoise(s: TurnState): TurnState { return s.fresh ? { ...s, fresh: false } : s; }

// Mientras el detector resuelve un silencio, conservar el turno sin dar permiso de escritura.
// Este plazo solo limita la espera: únicamente onNoise o las palabras resuelven la entrada.
export const WORDLESS_NOISE_MS=4000;
export function pendingSpeechWindow(waited:number,fresh:boolean,classifyingNoise:boolean){
  return waited<1500 || fresh&&classifyingNoise&&waited<1500+WORDLESS_NOISE_MS+100;
}

export function onDelta(s: TurnState, delta: string): TurnState {
  if ((s.fresh || s.final) && !hasWords(delta)) return s;
  const base = begin(s);
  return { ...base, text: (base.text + delta).slice(-600) };
}

/** `done` marca la frase completa; si el turno no traía palabras (ruido), se ignora y la orden anterior sigue vigente. */
export function onDone(s: TurnState, said: string): TurnState {
  // Un final sin palabras (ruido) nunca borra la orden vigente ni abre turno.
  if (!hasWords(said)) return onNoise(s);
  if (!s.fresh && s.final && said.trim() && said.slice(-600) === s.text) return s; // el mismo final repetido
  const base = begin(s);
  return { ...base, final: true, text: said.trim() ? said.slice(-600) : base.text };
}

type Wire = Record<string,unknown>;
const comparable=(text:string)=>text.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const key = (value:unknown) => typeof value==="string" && value.length<=160 ? value : "";
function remember(set:Set<string>, id:string) {
  if (!id) return;
  set.add(id);
  if (set.size>256) set.delete(set.values().next().value!);
}

/** Estado privado del canal. Una respuesta marca una frontera posible, nunca una autorización. */
export class LiveInputTurns {
  private events=new Set<string>();
  private timelineEnd=0;
  private questionFloor=0;
  private spokenQuestion="";
  private spokenAt=0;
  private staleReply=false;
  // La frontera pertenece a la propuesta, no a cada lectura. Un fragmento anterior
  // puede llegar tarde. Conserva la conversación pero nunca lo uses para aprobar.
  asked(){this.questionFloor=this.timelineEnd;this.staleReply=false;this.spokenQuestion="";this.spokenAt=0;}
  // Sin fragmentos del profesional, exigir la pregunta exacta que acaba de pronunciar Niza.
  heardQuestion(question:string,now:number){
    const target=comparable(question);
    return this.boundary&&!this.started&&this.spokenAt>0&&now>=this.spokenAt&&now-this.spokenAt<15000&&
      target.length>=12&&comparable(this.spokenQuestion).endsWith(target);
  }
  recoverAnswer(question:string,text:string,now:number){
    if(!this.heardQuestion(question,now)||!hasWords(text))return null;
    this.order++;remember(this.retired,this.item);this.item="";this.pending="";
    this.previous=this.fragment;this.fragment=comparable(text);this.spoken=true;this.ended=true;
    this.recovered=true;this.localBoundary=false;this.idlessAfterRecovery=true;
    this.boundary=false;this.spokenQuestion="";this.staleReply=false;this.toolAt=undefined;
    return {message:{type:"session.input_transcript.done",transcript:text},begin:true as const};
  }
  replyInWindow(){return !this.staleReply;}
  // Identidad local, nunca se persiste. Live puede empezar la respuesta
  // antes de transcribir el audio. Un inicio sin palabras no autoriza nada.
  private acceptedInput=Symbol();
  private pendingInput?:symbol;
  get responseInput(){return this.pendingInput??this.acceptedInput;}
  get waitingInput(){return this.pendingInput;}
  private order=0;
  private contradictedOrder=-1;
  /** Un cierre contradictorio no es otra orden. Su veto dura hasta la próxima intervención con palabras. */
  finalContradicted(){return this.contradictedOrder===this.order;}
  private responses=new Map<string,number>();
  // Respuesta creada después de una frontera o del inicio de audio, pero antes de recibir
  // palabras. No es autorización; permite esperar únicamente una confirmación exacta.
  private earlyResponses=new Map<string,number>();
  private responseId(raw:Wire){
    const inner=raw.event as Wire|undefined;
    return key(inner?.response_id??raw.response_id);
  }
  awaitingVoice(raw:Wire){
    const origin=this.earlyResponses.get(this.responseId(raw));
    return origin!==undefined && (this.order===origin || this.order===origin+1);
  }
  staleResponse(raw:Wire){
    const id=this.responseId(raw);
    const owner=this.responses.get(id);
    if(owner!==undefined)return owner!==this.order;
    const early=this.earlyResponses.get(id);
    return early!==undefined && this.order>early+1;
  }
  private retired=new Set<string>();
  private item="";
  private pending="";
  private started=false;
  private spoken=false;
  private ended=false;
  private boundary=false;
  // Tiempos del audio del proveedor, nunca el reloj de recepción de WebRTC.
  private inputEnd:number|undefined;
  private outputStart:number|undefined;
  private continuousInput(m:Wire,value:string,now:number){
    if(this.ended||this.started||this.recovered||!this.boundary||!this.fragment||this.item||m.item_id)return false;
    // Los relojes solos no autorizan concatenar otra frase, un destino o una cifra.
    if(!/^\p{Ll}+[.,!]?$/u.test(value))return false;
    // Una negativa corta no debe quedar pegada al final de una palabra.
    if(/^(?:no|alto|para|deten|esper|cancel|corrig|cambi|otr|pero|mejor|sal|abr|envi|anul|elimin|borr|busc|guard|modific|agreg|quit|falt|descart)/.test(comparable(value)))return false;
    const start=m.start_ms,end=m.end_ms;
    if(start!==undefined||end!==undefined){
      return typeof start==="number"&&typeof end==="number"&&this.inputEnd===start&&
        this.outputStart!==undefined&&start<end&&end<=this.outputStart;
    }
    // Sin reloj solo hay evidencia si completa una palabra partida, nunca por proximidad.
    return this.toolAt!==undefined&&now>=this.toolAt&&now-this.toolAt<1500&&
      /^(?:si)?(?:gu|gua|guar|guard)$/.test(this.fragment)&&
      /^(?:si)?guardal[ao]$/.test(this.fragment+comparable(value))&&/^\p{L}+$/u.test(value);
  }
  // Solo en memoria del canal. El proveedor puede omitir tanto item_id como event_id.
  private fragment="";
  private previous="";
  private toolAt:number|undefined;
  private recovered=false;
  private localBoundary=false;
  private idlessAfterRecovery=false;
  /** Un final recuperado pertenece a la intervención que ya tiene palabras, no crea otra. */
  recoverFinal(expected:string,text:string):{message:Wire;begin:false}|null {
    if(!this.spoken||this.started||this.ended||!hasWords(text)||comparable(expected)!==this.fragment)return null;
    this.fragment=comparable(text.slice(-600));this.ended=true;this.recovered=true;this.localBoundary=false;this.idlessAfterRecovery=false;
    return {message:{type:"session.input_transcript.done",transcript:text,...(this.item?{item_id:this.item}:{})},begin:false};
  }
  localVoiceBoundary(){if(this.recovered)this.localBoundary=true;return this.recovered;}
  /** El final tardío contradictorio revoca la autoridad; nunca se convierte en otra orden. */
  recoveredConflict(raw:Wire){
    if(!this.recovered)return false;
    const m=raw.type==="response.event"&&raw.event&&typeof raw.event==="object"?raw.event as Wire:raw;
    // Un inicio inequívoco de otro ítem puede llegar antes de Web Audio.
    // read() aplica la misma vinculación y conserva el veto de los finales tardíos.
    const nextItem=this.started&&!!this.pending&&this.pending!==this.item&&key(m.item_id)===this.pending;
    if(!nextItem&&!this.localBoundary&&m.type==="session.input_transcript.delta"&&typeof m.delta==="string"&&hasWords(m.delta)&&
       !this.fragment.startsWith(comparable(m.delta)))return true;
    if(!/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.(completed|done)$/.test(key(m.type)))return false;
    const id=key(m.item_id),text=m.transcript??m.text;
    return (!id||id===this.item||!this.item&&!this.localBoundary&&!this.retired.has(id))&&typeof text==="string"&&hasWords(text)&&comparable(text.slice(-600))!==this.fragment;
  }


  noise() {
    if (!this.started) return;
    remember(this.retired,this.pending);
    this.pendingInput=undefined;
    this.pending="";
    this.started=false;
    this.boundary=true;this.toolAt=undefined;this.inputEnd=undefined;this.outputStart=undefined;
  }

  read(raw:Wire, now=performance.now(), veto?:(text:string)=>boolean):{message:Wire;begin?:boolean}|null {
    const m=raw.type==="response.event" && raw.event && typeof raw.event==="object" ? raw.event as Wire : raw;
    const type=key(m.type);
    const pass={message:raw};
    if(typeof m.end_ms==="number"&&Number.isFinite(m.end_ms)&&m.end_ms>=0&&
        (type==="session.input_transcript.delta"||type==="session.output_transcript.delta"))
      this.timelineEnd=Math.max(this.timelineEnd,m.end_ms);
    if(type==="session.output_transcript.delta"&&typeof m.delta==="string"&&typeof m.start_ms==="number"&&m.start_ms>=this.questionFloor){
      this.spokenQuestion=(this.spokenQuestion+m.delta).slice(-600);this.spokenAt=now;
    }
    const start=type==="input_audio_buffer.speech_started";
    const stop=type==="input_audio_buffer.speech_stopped";
    const match=/^(?:session\.input_transcript|conversation\.item\.input_audio_transcription)\.(delta|completed|done)$/.exec(type);
    if (!match && !start && !stop) {
      if(type==="session.output_transcript.delta"&&this.spoken&&typeof m.start_ms==="number"&&
          Number.isFinite(m.start_ms)&&m.start_ms>=0)
        this.outputStart=Math.min(this.outputStart??Infinity,m.start_ms);
      if(type==="response.created"){
        const response=key((m.response as Wire|undefined)?.id??m.response_id);
        if(response && !this.responses.has(response) && !this.earlyResponses.has(response)){
          if(this.started || this.spoken && this.boundary){
            this.earlyResponses.set(response,this.order);
            if(this.earlyResponses.size>256)this.earlyResponses.delete(this.earlyResponses.keys().next().value!);
          }else if(this.spoken){
            this.responses.set(response,this.order);
            if(this.responses.size>256)this.responses.delete(this.responses.keys().next().value!);
          }
        }
      }
      if (this.spoken && (/^(session\.output_transcript|response\.(audio_transcript|output_audio_transcript))\./.test(type) || type==="response.done" || type==="session.output_audio.delta")) this.boundary=true;
      if (type==="response.output_item.done" && (m.item as Wire|undefined)?.type==="function_call") this.toolAt=now;
      return pass;
    }
    const item=key(m.item_id);
    // Antes de deduplicar: Live puede reutilizar event_id para rectificar el mismo ítem.
    if(this.ended&&item&&item===this.item&&match&&match[1]!=="delta"){
      const said=m.transcript??m.text;
      if(typeof said==="string"&&hasWords(said)&&comparable(said.slice(-600))!==this.fragment)
        this.contradictedOrder=this.order;
    }
    const wireId=key(m.event_id)||key(raw.event_id);
    // Algunos canales reutilizan event_id al terminar el mismo segmento.
    const event=wireId?type+":"+wireId:"";
    if (this.retired.has(item)||this.events.has(event)) return null;
    remember(this.events,event);
    if (start) {
      if (item && (item===this.pending || item===this.item)) return null;
      if (this.pending && item && this.pending!==item) remember(this.retired,this.pending);
      this.started=true;
      this.pendingInput=Symbol();
      this.pending=item;
      return {message:m};
    }
    if (stop) {
      if (item && this.pending && item!==this.pending) return null;
      // El detector de silencio suele adelantarse a las últimas palabras.
      return {message:m};
    }
    const done=match![1]!=="delta";
    // Un final sin identidad tras el rescate de un turno previo no puede
    // corroborar una nueva intervención sin ID. Exigir su propio audio.
    if(this.idlessAfterRecovery&&done&&!(item&&(item===this.item||this.started&&item===this.pending)))return null;
    // Tras un rescate, los eventos retrasados sin identificador no pueden abrir un turno
    // nuevo por sí solos. Se necesita otra voz local o un inicio de audio inequívoco.
    if(this.recovered){
      if(item&&item===this.item)return null;
      if(!this.localBoundary&&!(item&&this.started&&this.pending===item))return null;
      if(done&&!item)return null;
    }
    const value=done?m.transcript??m.text:m.delta;
    const words=typeof value==="string" && hasWords(value);
    const id=item||this.pending||(!this.started&&!this.ended?this.item:"");
    if (item && this.pending && this.pending!==item) return null;
    const same=!!id && this.item===id;
    if (same && (this.ended || this.started)) return null;
    if (!words && done && this.started) {
      this.noise();
      return {message:{type:"session.input_transcript.done",transcript:""}};
    }
    if (!words && (done || !this.spoken || this.pending || this.ended || id && !same)) return null;
    // Un final tardío puede cerrar el fragmento actual. Nunca se corta solo por tiempo.
    const continued=words&&!done&&this.continuousInput(m,value,now)&&!veto?.(value);
    const begin=words && !same && !continued && (this.started || !this.spoken || this.recovered&&this.localBoundary || !!(id && this.item) ||
      !done && (this.boundary || this.toolAt!==undefined && now-this.toolAt>=1500));
    if (words) {
      this.spokenQuestion="";this.spokenAt=0;
      if(begin||this.ended)this.staleReply=false;
      if(typeof m.start_ms==="number"&&m.start_ms<this.questionFloor)this.staleReply=true;
      const part=comparable(value.slice(-600));
      // Sin ID, un final repetido del segmento anterior no puede sustituir las palabras nuevas.
      if (done && !item && !begin) {
        if (this.ended && part===this.fragment) return null;
        if (!this.ended && this.previous && part.startsWith(this.previous) && !part.startsWith(this.fragment) && !veto?.(value)) return null;
      }
      if (begin || this.ended) {
        if(this.recovered)this.idlessAfterRecovery=!id;
        else if(id)this.idlessAfterRecovery=false;
        this.recovered=false;this.localBoundary=false;
        this.order++;
        this.acceptedInput=this.pendingInput??Symbol();
        this.previous=this.fragment;
        this.fragment="";
        remember(this.retired,this.item);
        this.item="";
      }
      // Un final nativo puede ser el primer y único evento del turno. Al hacer la siguiente
      // pregunta, un «sí» anterior a ese final también debe quedar fuera de ventana.
      if(done&&typeof m.end_ms==="number"&&Number.isFinite(m.end_ms)&&
         typeof m.start_ms==="number"&&m.start_ms>=0&&m.start_ms<m.end_ms)
        this.timelineEnd=Math.max(this.timelineEnd,m.end_ms);
      this.inputEnd=!done&&typeof m.end_ms==="number"&&Number.isFinite(m.end_ms)&&
        typeof m.start_ms==="number"&&m.start_ms>=0&&m.start_ms<m.end_ms?m.end_ms:undefined;
      if(!continued)this.outputStart=undefined;
      this.fragment=done?part:(this.fragment+part).slice(-600);
      this.pendingInput=undefined;
      if (id) this.item=id;
      this.pending="";
      this.started=false;
      this.spoken=true;
      this.ended=done;
      // Llegó antes de la salida en el audio. La frontera sigue vigente para la próxima voz.
      this.boundary=continued;
      this.toolAt=undefined;
    }
    return {message:{...m,...(!item&&id?{item_id:id}:{}),type:done?"session.input_transcript.done":"session.input_transcript.delta"},begin};
  }
}
