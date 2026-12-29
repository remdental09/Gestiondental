// Vocabulario para ubicar una orden de liberar la agenda. Sin dependencias: también lo usa el diagnóstico.
export const fold=(text:string)=>text.replace(/(\d)\.(?=\d)/g,"$1/").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}:/-]+/gu," ").trim();

// GPT-Live ya interpretó la orden y SpeakDent comprueba el día y el bloqueo. Esta lista solo ubica el verbo para leer la
// fecha que lo acompaña: una forma de hablar que falte aquí no niega la orden si nombra el día exacto (`declaredDay`).
const dayName=String.raw`(?:hoy|(?:pasado )?manana|(?:proximo )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|\d{1,2}(?= de [a-z]|$| (?:por favor|porfa|gracias|nomas|porque|que|para|ya que|completo)\b))`;
const article="(?:(?:el|la|mi|ese|esa|este|esta) )?",noun="(?:dia|fecha|agenda|horario)";
export const unlockVerb=new RegExp(String.raw`\b(?:`+[
  "desbloque(?:a|as|ar|es|alo|ala|ame|amelo|amela)",
  // «quita ese bloqueo», «libera la hora»
  String.raw`(?:quita|retira|elimina|levanta|saca|borra)(?:r|me|s)? (?:el |ese |este )?bloqueo`,
  `(?:libera|habilita|abre|abri)(?:r|s|me|rme)? ${article}(?:${noun}|bloqueo)`,
  `libera(?:r|me)? ${article}hora`,
  // «libérame el jueves», «abre el 31», «deja libre el jueves», «deja el jueves disponible»
  `(?:libera|habilita|abre|abri)(?:r|s|me|rme)? ${article}${dayName}`,
  `deja(?:r|s|me|rme)? ${article}(?:${noun} (?:(?:del?|el) )*)?(?:${dayName} )?(?:libre|disponible|abiert[oa])`
].join("|")+String.raw`)\b`);
export const mentionsUnlock=(text:string)=>unlockVerb.test(fold(text));
