import {declinesClinicalWrite,lateVoiceAffirmation} from "./live-voice-confirm.ts";

/** Guardado de evoluciones bloqueado tras un «sí» válido (26-dic-2026, Luis: «tengo este serio problema con las evoluciones»).
 * El recorrido real mostró dos trabas: la voz casi nunca entrega el cierre de la frase, y la orden ya aceptada se anulaba
 * con cualquier ruido mientras se releía la ficha (unos 6 segundos).
 */
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

/** Orden que nombra la acción («guárdala», «sí, guarda la evolución»). Un «sí» suelto no lo es. */
export function namesReviewSave(text:string):boolean {
  return lateVoiceAffirmation("save_clinical_review",text)&&/\b(?:guard|registr)\w*/.test(words(text));
}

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
