import {declinesClinicalWrite,lateVoiceAffirmation} from "./live-voice-confirm.ts";

/** Guardado de evoluciones bloqueado tras un «sí» válido (26-dic-2026, Luis: «tengo este serio problema con las evoluciones»).
 * El recorrido real mostró dos trabas: la voz casi nunca entrega el cierre de la frase, y la orden ya aceptada se anulaba
 * con cualquier ruido mientras se releía la ficha (unos 6 segundos).
 */
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

/** Lo que se dijo después de aceptar retira o cambia la propuesta. Ruido, «gracias» u otra conversación no lo hacen. */
export function withdrawsReviewSave(text:string):boolean {
  const said=words(text);
  if(!said)return false;
  return declinesClinicalWrite(text)||/^no\b/.test(said)||
    /\b(?:pero|espera\w*|corrig\w*|corrij\w*|cambi\w*|agreg\w*|anad\w*|falt\w*|quit\w*|borr\w*|modific\w*|equivo\w*|error|incorrect\w*|descart\w*|cancel\w*|detente|otr[ao] (?:pieza|paciente|ficha))\b/.test(said);
}

/** `withdrawals` cuenta las negativas y correcciones oídas en la sesión, no solo la última frase. */
export type ReviewAnswer={turn:number;text:string;withdrawals:number};

/** La orden se aceptó con estas palabras y en este turno. La anula cualquier negativa o corrección posterior,
 * aunque después se diga otra cosa («no la guardes»… «gracias»). */
export function reviewSaveStands(accepted:ReviewAnswer,now:ReviewAnswer):boolean {
  return now.withdrawals===accepted.withdrawals&&
    (now.turn===accepted.turn&&now.text===accepted.text||!withdrawsReviewSave(now.text));
}

/** El respaldo oyó completa la respuesta a esta pregunta, pero el canal la entregó cortada o con otra terminación
 * («guard» / «guárdala»). Vale solo si el audio completo es un «sí» inequívoco y lo parcial no lo contradice. */
export function sameReviewAnswer(partial:string,full:string):boolean {
  const a=words(partial),b=words(full);
  return !!a&&lateVoiceAffirmation("save_clinical_review",full)&&!withdrawsReviewSave(partial)&&
    (b.startsWith(a)||lateVoiceAffirmation("save_clinical_review",partial));
}

/** Guardar una evolución como un presupuesto (26-dic-2026, Luis: «dale los dos cambios»).
 *
 * Tras «¿la guardo?», la llamada de Niza basta: no se exige el cierre de la frase ni una fórmula exacta. SpeakDent solo comprueba
 * que alguien contestó después de la pregunta y que no fue un «no», una corrección ni otra pregunta. La propuesta, la ficha y la
 * revisión exactas las sigue comprobando VoiceConfirmationTurns.
 */
export class ReviewReply {
  private id="";
  private turn=0;
  private question="";
  private spoke=false;
  private heardWords=false;
  private withdrawn=false;
  private last="";
  /** Una pregunta nueva empieza de cero; releer la misma no borra lo ya contestado. */
  offered(id:string,turn:number,question:string){
    if(this.id===id)return;
    this.id=id;this.turn=turn;this.question=words(question);
    this.spoke=this.heardWords=this.withdrawn=false;this.last="";
  }
  /** El parlante puede devolver la propia pregunta de Niza: no es una respuesta. */
  private echo(said:string){
    return said===this.question.split(" ")[0]||said.includes(" ")&&(" "+this.question+" ").includes(" "+said+" ");
  }
  hear(turn:number,text:string){
    const said=words(text);
    if(!this.id||turn<=this.turn||!said||this.echo(said))return;
    this.spoke=this.heardWords=true;this.last=text;
    if(withdrawsReviewSave(text))this.withdrawn=true;
    else if(lateVoiceAffirmation("save_clinical_review",text))this.withdrawn=false;
  }
  /** Se oyó una voz después de la pregunta, aunque el canal todavía no entregue palabras. */
  voice(){if(this.id)this.spoke=true;}
  /** Lo que oyó el respaldo de audio. Sin palabras del canal, solo un «sí» claro cuenta como respuesta. */
  recovered(text:string){
    if(withdrawsReviewSave(text))this.withdrawn=true;
    else if(!this.heardWords&&!lateVoiceAffirmation("save_clinical_review",text))this.spoke=false;
  }
  /** Contestó, pero todavía no hay palabras que revisar. */
  get wordless(){return this.spoke&&!this.heardWords;}
  /** Ya hay una respuesta con palabras que permite guardar esta propuesta. */
  accepted(id:string){return this.heardWords&&!this.problem(id);}
  problem(id:string|undefined):"review_order_binding"|"review_turn_same"|"review_declined"|"review_reply_question"|undefined {
    if(!id||id!==this.id)return "review_order_binding";
    if(this.withdrawn)return "review_declined";
    if(!this.spoke)return "review_turn_same";
    if(/[¿?]/.test(this.last)&&!/\b(?:si|guard\w*|registr\w*)\b/.test(words(this.last)))return "review_reply_question";
  }
}
