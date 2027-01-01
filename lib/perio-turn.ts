// El navegador puede emitir speechend, end y un final tardío para la misma respuesta.
export class PerioTurn {
  private timer?:ReturnType<typeof setTimeout>;
  generation=0;
  private voiced=false;
  private consumed=false;
  private readonly recover:()=>void;
  constructor(recover:()=>void){this.recover=recover;}
  cancel(){this.generation++;clearTimeout(this.timer);this.voiced=false;this.consumed=true;}
  begin(){this.cancel();this.consumed=false;}
  speech(){if(!this.consumed){this.voiced=true;clearTimeout(this.timer);}}
  endSpeech(wait=650){
    if(this.consumed||!this.voiced)return false;
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>{if(!this.consumed){this.cancel();this.recover();}},wait);
    return true;
  }
  final(){if(this.consumed)return false;this.cancel();return true;}
}
export const isPerioResume=(s:string)=>/^(?:sigue|contin[uú]a|continuar|reanuda|reanudar|reintentar|reintenta(?: escucha)?|retoma)(?: por favor)?[.!]?$/iu.test(s.trim());
