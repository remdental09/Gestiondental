import type {LiveDictationResult} from "./live-dictation-bridge.ts";
export type HandoffPhase="processing"|"proposal"|"literal"|"uncertain";
export type HandoffNotice={id:number;phase:HandoffPhase};
export const HANDOFF_TEXT:Record<HandoffPhase,string>={
 processing:"SpeakDent está corrigiendo el dictado. Niza cierra la conversación para ahorrar minutos.",
 proposal:"Propuesta clínica preparada. Revísala en la ficha; aún no está guardada.",
 literal:"Corrección no disponible. Revisa el dictado literal en la ficha; aún no está guardado.",
 uncertain:"No se confirmó la preparación. Revisa la ficha antes de repetir el dictado."
};
/** A motor, not the voice transport, must acknowledge actual acceptance. Scope remains mandatory after handoff. */
export class DictationHandoff {
 private accepted=false;
 private readonly voiceCurrent:()=>boolean;
 private readonly scopeCurrent:()=>boolean;
 private readonly allowed:boolean;
 constructor(voiceCurrent:()=>boolean,scopeCurrent:()=>boolean,allowed:boolean){this.voiceCurrent=voiceCurrent;this.scopeCurrent=scopeCurrent;this.allowed=allowed;}
 accept():void {if(this.allowed&&this.voiceCurrent()&&this.scopeCurrent())this.accepted=true;}
 get detached(){return this.accepted;}
 isCurrent=()=>this.scopeCurrent()&&(this.accepted||this.voiceCurrent());
}
export function handoffPhase(result:LiveDictationResult):HandoffPhase{
 if(result.prepared!==true||result.shown!==true||result.saved!==false)return "uncertain";
 return result.motorFailed?"literal":"proposal";
}
/** Fixed text only. Local voices only; never send clinical content or open a GPT-Live session. */
export function speakHandoffNotice(phase:HandoffPhase):boolean{
 if(phase==="processing"||typeof window==="undefined"||typeof SpeechSynthesisUtterance==="undefined")return false;
 try{
  const synth=window.speechSynthesis;
  if(!synth||synth.speaking||synth.pending)return false;
  const voice=synth.getVoices().find(v=>v.localService&&/^es(?:-|$)/i.test(v.lang)&&v.lang.toLowerCase()!=="es-es");
  if(!voice)return false;
  const msg=new SpeechSynthesisUtterance(HANDOFF_TEXT[phase]);
  msg.voice=voice;msg.lang=voice.lang;
  synth.speak(msg);return true;
 }catch{return false;}
}
