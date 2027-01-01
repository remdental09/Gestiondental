import {universalConsent} from "./niza-consent.ts";
import {declinesAction,voiceWithdrawal} from "./live-voice-confirm.ts";
import {retractsOrder} from "./niza-order-stop.ts";
import {normalizeHangUp} from "./live-hangup.ts";
import {plainUnlock,withoutOffer} from "./niza-unlock-reply.ts";

/** 30-dic-2026, Luis: «¿vamos a solucionar palabra por palabra según lo que diga el usuario o esto se va a solucionar de fondo?».
 *
 * Niza interpreta la respuesta y la informa en `professionalReply`. SpeakDent no vuelve a decidir si fue un «sí»: comprueba hechos.
 * Que se oyó a alguien después de la pregunta, que los datos son exactamente los ofrecidos y que nada de lo oído los niega o los cambia.
 * No agregar aquí formas de aceptar. Solo para lo que se puede deshacer: eliminar, anular, cobrar, firmar, enviar y las series
 * completas siguen exigiendo un «sí» claro.
 */
export type DeclaredAnswer="accepts"|"rejects"|"changes"|"unclear";
const answers=["accepts","rejects","changes","unclear"] as const;
const reversible=new Set(["create_agenda_block","remove_agenda_block","create_appointment","move_app_appointment","move_agenda_event"]);
export const declaresAnswer=(name:string)=>reversible.has(name);
export const trustsAnswer=(name:string,args:Record<string,unknown>)=>reversible.has(name)&&args.removeScope!=="series";

export const DECLARED_ANSWER_PROPERTY={professionalReply:{type:"string",enum:[...answers],
  description:"Solo con confirmationId: qué contestó el profesional a tu pregunta. accepts si la aceptó con cualquier frase, rejects si no quiere, changes si cambió un dato, unclear si no contestó eso."}} as const;

/** Es un dato de la conversación: se separa antes de comparar, ejecutar o registrar los argumentos. */
export function splitDeclaredAnswer(args:Record<string,unknown>):{args:Record<string,unknown>;declared?:DeclaredAnswer}{
  if(!("professionalReply" in args))return {args};
  const {professionalReply,...rest}=args;
  return {args:rest,declared:answers.find(value=>value===professionalReply)};
}

/** Un «no» claro detiene siempre, aunque Niza haya entendido otra cosa. «Sí, porque no viajo» o «sí, no más» no niegan. */
export function refusesOffer(name:string,text:string):boolean {
  if(universalConsent(text)==="deny")return true;
  const said=normalizeHangUp(text).replace(/\bno mas\b/g," ").replace(/\s+/g," ").trim();
  return !!said&&(voiceWithdrawal(name,"effect",text)||declinesAction(name,text)||retractsOrder(text)||
    /^(?:(?:ya|niza|oye|ay|eh|pero) )*para(?: ya| niza| por favor| ahi)*$|\b(?:nunca|jamas|tampoco|negativo|nones|nica|ni se te ocurra|para nada|de ningun(?:a manera| modo)|arrepent\w*|(?:un|espera un) (?:momento|segundo|minuto))\b/.test(said)||
    /\bno(?: gracias| por favor)?$|^(?:mejor|todavia|aun) no\b|\bno (?:se|quiero|me sirve|puedo|ese|esa|esta bien|era)\b/.test(said));
}

const facts=/\b(?!1\b)\d+\b|\b(?:1|una) hora\b|\b(?:doctora?|dra?|profesional|dentista|lunes|martes|miercoles|jueves|viernes|sabado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|hoy|ayer|box|otr[ao]s?|serie|tambien|solo|solamente|cada|despues|luego|cuando|tarde|noche|mediodia|media hora|dej[ae]\w*|manten\w*)\b|\bmanana\b|\bmas rato\b|\ba las? \d|\d{1,2}:\d\d|\bel \d{1,2}\b/;
const asks=/^(?:(?:y|pero|niza|oye) )*(?:que|cual|cuales|cuando|cuanto|cuantos|quien|como|donde|por que|a que)(?: |$)/;
/** Nombra un dato que no estaba en la pregunta, aplaza o pregunta otra cosa: ya no es la propuesta que se leyó. */
export function changesOffer(text:string,question:string,today?:string):boolean {
  if(universalConsent(text)==="ambiguous")return true;
  let rest=" "+withoutOffer(plainUnlock(text),question,today)+" ";
  // Las horas exactas de la pregunta se pueden repetir («sí, a las diez» para una cita a las 10:00).
  for(const [,hour,minute] of question.matchAll(/ a las (\d{1,2}):(\d\d)/g)){
    const n=Number(hour),names=[n,...(n>12?[n-12]:[])].join("|");
    const shape=minute==="00"?"(?::00)?":minute==="30"?"(?::30| 30| y media| y 0.5)":minute==="15"?"(?::15| 15| y cuarto)":`(?::| y | )${minute}`;
    const part=n<12?"manana":n<20?"tarde":"noche";
    rest=rest.replace(new RegExp(` a las? 0?(?:${names})${shape}(?= )`,"g")," ").replace(new RegExp(` (?:de|en|por) la ${part}(?= )`,"g")," ");
  }
  for(const [,minutes] of question.matchAll(/\b(\d{1,3}) min/g))rest=rest.replace(new RegExp(` ${minutes} min(?:utos?)?(?= )`,"g")," ");
  return facts.test(rest)||/[¿?]/.test(text)&&asks.test(normalizeHangUp(text));
}
