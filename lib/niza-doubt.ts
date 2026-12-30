import {retractsOrder} from "./niza-order-stop.ts";
import {normalizeHangUp} from "./live-hangup.ts";
import {insistsOnSend} from "./niza-review-acceptance.ts";
import type {VoiceQuestion} from "./live-voice-confirm.ts";

/** Regla común (29-dic-2026, Luis: «que los bloqueos no sigan»): GPT-Live ya entendió la orden. Que SpeakDent no reconozca
 * la forma de decirla es una duda, y una duda se pregunta una vez con los datos reales. Solo detiene lo que la contradice:
 * una negativa, una espera, una corrección u otra cosa pedida. No agregar aquí formas de pedir, solo formas de negar. */
const holds=/\b(?:no|nunca|jamas|ni|sin|tampoco|todavia|despues|espera\w*|detente|detener|olvid\w*|cancel\w*|desist\w*|dejalo|dejala|mejor)\b/;
export function holdsBack(text:string){
  return holds.test(normalizeHangUp(text));
}

const stop=/^(?:(?:niza|oye|ay|eh|pero|no|ya) )*(?:no|espera\w*|detente|alto|para|olvidal[ao]|cancelal[ao]|cancela|dejal[ao](?: asi| ahi)?|(?:todavia|aun|mejor) no|no l[ao] hagas)(?: (?:por favor|porfa|gracias|niza|un (?:momento|segundo|poco)|ya))*$/;
/** La frase entera es un alto («No, espera»): no se hace ni se pregunta. Un «no» con otro contenido sí se pregunta. */
export const stopsNow=(text:string)=>stop.test(normalizeHangUp(text))||retractsOrder(text);

/** Un recordatorio de cita sin canal reconocido: ¿hay algo que lo contradiga? WhatsApp solo prepara un enlace; el correo además pregunta. */
export function messageContradicted(text:string,channel:"whatsapp"|"email"){
  const said=normalizeHangUp(text);
  if(!said||holdsBack(text)&&!insistsOnSend(text))return true;
  return (channel==="whatsapp"?/\b(?:correo|email|mail)\b/:/\b(?:whats?app|wasap|watsap|guasap|guatsap|wsp)\b/).test(said)||
    /\b(?:presupuestos?|cotizacion|recetas?|certificados?|documentos?|boletas?|informes?|consentimientos?)\b/.test(said);
}

/** Vista no reconocida como pedida. Niza no abre pantallas por su cuenta: pregunta solo si se la pidieron, y el «sí» la abre. */
export function viewOffer(text:string,ask:(question:string)=>VoiceQuestion){
  const closed={shown:false as const,displayNotRequested:true as const};
  if(!normalizeHangUp(text)||holdsBack(text))return {...closed,message:"No se pidió ver una pantalla. Sigue por la conversación con la función directa de consulta o gestión."};
  const {question,confirmationId,needsVoiceConfirmation,done}=ask("¿Te lo muestro en pantalla?");
  return {...closed,needsVoiceConfirmation,done,question,confirmationId,
    message:"No abrí la pantalla. Si solo pidió un dato o una gestión, usa la función directa y no hagas esta pregunta. Si pidió verla, pregunta una vez «"+question+"» y con el «sí» repite la misma llamada con confirmationId="+confirmationId+"."};
}
