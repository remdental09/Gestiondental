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
/**
 * Traspaso automático APAGADO (14-dic-2026). Al dictar una evolución, Niza cortaba la conversación en plena tarea
 * y, al terminar el motor, la voz del navegador anunciaba «Propuesta clínica preparada…»: el profesional oía una
 * segunda voz distinta y una Niza que se callaba de golpe. Regla de Luis: nunca cortar mientras Niza trabaja y una
 * sola voz. Niza espera el resultado del motor y lo dice ella; el aviso en pantalla queda solo como texto.
 */
export const DICTATION_HANDOFF_ENABLED=false;
