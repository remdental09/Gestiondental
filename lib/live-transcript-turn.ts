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
/** Palabras que llegan tras una frase ya final (o con voz nueva sin resolver) son una orden nueva, no la continuación de la anterior. */
const begin = (s: TurnState): TurnState => s.fresh || s.final ? { turn: s.turn + 1, final: false, text: "", fresh: false } : s;

export function onSpeechStarted(s: TurnState): TurnState { return { ...s, fresh: true }; }

/** La voz nueva no trajo palabras a tiempo (ruido o eco sin transcripción): la orden vigente vuelve a valer. */
export function onNoise(s: TurnState): TurnState { return s.fresh ? { ...s, fresh: false } : s; }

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
const key = (value:unknown) => typeof value==="string" && value.length<=160 ? value : "";
function remember(set:Set<string>, id:string) {
  if (!id) return;
  set.add(id);
  if (set.size>256) set.delete(set.values().next().value!);
}

/** Estado privado del canal. Una respuesta marca una frontera posible, nunca una autorización. */
export class LiveInputTurns {
  private events=new Set<string>();
  private retired=new Set<string>();
  private item="";
  private pending="";
  private started=false;
  private spoken=false;
  private ended=false;
  private boundary=false;
  private toolAt:number|undefined;

  read(raw:Wire, now=performance.now()):{message:Wire;begin?:boolean}|null {
    const m=raw.type==="response.event" && raw.event && typeof raw.event==="object" ? raw.event as Wire : raw;
    const type=key(m.type);
    const pass={message:raw};
    const start=type==="input_audio_buffer.speech_started";
    const stop=type==="input_audio_buffer.speech_stopped";
    const match=/^(?:session\.input_transcript|conversation\.item\.input_audio_transcription)\.(delta|completed|done)$/.exec(type);
    if (!match && !start && !stop) {
      if (this.spoken && (/^(session\.output_transcript|response\.(audio_transcript|output_audio_transcript))\./.test(type) || type==="response.done" || type==="session.output_audio.delta")) this.boundary=true;
      if (type==="response.output_item.done" && (m.item as Wire|undefined)?.type==="function_call") this.toolAt=now;
      return pass;
    }
    const item=key(m.item_id);
    const event=key(m.event_id)||key(raw.event_id);
    if (this.retired.has(item)||this.events.has(event)) return null;
    remember(this.events,event);
    if (start) {
      if (item && (item===this.pending || item===this.item)) return null;
      if (this.pending && item && this.pending!==item) remember(this.retired,this.pending);
      this.started=true;
      this.pending=item;
      return {message:m};
    }
    if (stop) {
      if (item && this.pending && item!==this.pending) return null;
      this.boundary=true;
      return {message:m};
    }
    const done=match![1]!=="delta";
    const value=done?m.transcript??m.text:m.delta;
    const words=typeof value==="string" && hasWords(value);
    const id=item||this.pending;
    if (item && this.pending && this.pending!==item) return null;
    const same=!!id && this.item===id;
    if (same && (this.ended || this.started)) return null;
    if (!words && done && this.started) {
      remember(this.retired,this.pending);
      this.pending="";
      this.started=false;
      this.boundary=true;
      return {message:{type:"session.input_transcript.done",transcript:""}};
    }
    if (!words && (done || !this.spoken || this.pending || this.ended || id && !same)) return null;
    // Un final tardío puede cerrar el fragmento actual. Nunca se corta solo por tiempo.
    const begin=words && !same && (this.started || !this.spoken || !!(id && this.item) ||
      !done && (this.boundary || this.toolAt!==undefined && now-this.toolAt>=1500));
    if (words) {
      if (begin || this.ended) {
        remember(this.retired,this.item);
        this.item="";
      }
      if (id) this.item=id;
      this.pending="";
      this.started=false;
      this.spoken=true;
      this.ended=done;
      this.boundary=false;
      this.toolAt=undefined;
    }
    return {message:{...m,type:done?"session.input_transcript.done":"session.input_transcript.delta"},begin};
  }
}
