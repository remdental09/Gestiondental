import {normalizeHangUp} from "./live-hangup.ts";

// El retiro pertenece al turno completo, aunque llegue pegado a una orden o
// en otro delta. La cortesía final no lo convierte en una orden afirmativa.
export function retractsOrder(text:string){
  const words=normalizeHangUp(text).replace(/(?: (?:por favor|porfa|gracias|niza|ya|ahora|un momento|un segundo))+$/,"");
  return /\b(?:cancela(?:l[ao]| eso| (?:la orden|la operacion|el desbloqueo|el bloqueo))?|anulal[ao]|olvidal[ao]|dej[ao]l[ao] asi|detente|me retracto|no l[ao] hagas|no hagas nada|mejor no)$/.test(words)||
    /(?:^|\b(?:pero|oye|niza|no|ya) )alto$/.test(words)||
    /[,.;!]\s*alto(?:\s|[,.!]|$)/i.test(text);
}
