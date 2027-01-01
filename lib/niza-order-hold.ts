import {isDelivery,neutralTail,withdrawsReviewSave} from "./niza-review-acceptance.ts";

/** Una orden aceptada no se pierde por lo que se oiga después (26-dic-2026, Luis: «Simplifica»).
 *
 * La receta de las 13:14 se bloqueó porque un trozo de voz llegó 0,56 s después de la orden y contó como un turno nuevo.
 * Quedan tres frenos: un «no» o una corrección, otra ficha y no repetir la misma acción. Un ruido, un «gracias», otra orden
 * o una conversación con el paciente no anulan lo que ya se pidió.
 */
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

const amount=/\b(?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veint\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien\w*|\w+cientos|quinientos|mil|lunes|martes|miercoles|jueves|viernes|sabado|domingo|hoy|manana|pasado|mediodia)\b/;
const correction=/\b(?:mejor|perdon|digo|quise decir|en realidad|en vez|me referia|sino|tampoco|anula\w*|elimina\w*|alto|deten\w*)\b|\bpara(?: niza| ya| por favor)*$/;
// Sigue la frase anterior («…a las once», «con dos cajas», «el de Ana»): completa o cambia la orden.
const continues=/^(?:(?:a(?! ver\b)|al|ante|con|del|de(?! acuerdo\b| nada\b)|desde|en|hacia|hasta|para|por(?! favor\b)|sin|sobre|y|e|o|u|que|el|la|los|las|un|una|es|son|solo|tambien|ademas) \w)/;

/** Guardar, emitir, imprimir o enviar algo ya preparado: «al paciente» o «para que lo firme» no agregan ningún dato.
 * En una orden cuyo texto se dicta (un recordatorio, una cita), la misma cola sí es contenido. */
const prepared=new Set(["save_clinical_review","save_budget_draft","print_budget","output_budget_pdf","print_local_document",
  "document_save","document_issue","document_print","document_pdf"]);
export const actsOnPrepared=(tool:string)=>prepared.has(tool)||isDelivery(tool);

// Conversación del sillón mientras se ejecuta: «un segundo», «dos minutos más», «la boca más abierta». No trae ningún dato.
const waiting=/\b(?:en )?(?:un|una|dos|tres|cuatro|cinco|diez|\d+) (?:segund\w*|minut\w*|moment\w*|rat\w*)\b(?: mas\b)?/g;
const posture=/^(?:(?:abre|abra|cierra|cierre) )?(?:(?:un poco|un poquito) (?:mas )?)?(?:la|las|el|los) (?:boca|lengua|cabeza|manos?|cara|menton|brazos?)\b/;
// El motivo de un bloqueo («que viajo», «porque no trabajo») no lo cambia si no trae otra fecha u hora.
const blockReason=/^(?:porque|ya que|es que|que) (?:no )?(?:(?:me|lo) )?(?:voy|viajo|tengo|salgo|puedo|trabajo|atiendo|estoy|hay)\b/;
const timed=new Set(["mark_teeth","set_tooth_status","set_tooth_surface","create_agenda_block","remove_agenda_block"]);
/** Lo dicho después niega, corrige o completa la orden: hay que atender la versión nueva. */
export function changesOrder(heard:string,tool=""):boolean {
  const said=words(heard);
  if(actsOnPrepared(tool)&&neutralTail(said))return false;
  if(!said)return false;
  if(withdrawsReviewSave(heard)||correction.test(said))return true;
  if(posture.test(said)&&!amount.test(said))return false;
  // En una cita o un recordatorio, «diez minutos» sí es un dato de la orden.
  const rest=timed.has(tool)||actsOnPrepared(tool)?said.replace(waiting," ").replace(/ +/g," ").trim():said;
  if(tool.endsWith("_agenda_block")&&blockReason.test(rest)&&!amount.test(rest))return false;
  return amount.test(rest)||continues.test(rest);
}

const polite=new Set("por favor porfa porfavor muchas gracias niza listo perfecto genial excelente ya eh mmm em ah".split(" "));
/** Cortesía sin contenido: no abre una orden nueva, así que la misma acción pedida otra vez es una repetición. */
export function onlyCourtesy(heard:string):boolean {
  const said=words(heard);
  return !!said&&said.split(" ").every(word=>polite.has(word));
}

const leadsCorrection=/^(?:pero|mejor|perdon|digo|quise decir|en realidad|me referia|espera\w*|alto|deten\w*|cancel\w*|corrig\w*|corrij\w*|no(?:$| (?:no|espera\w*|gracias|mejor|pero|perdon|cancel\w*|lo|la|todavia|ahora)\b))/;
export type HeardTurn={turn:number;text:string};
export const HEARD_TURNS=64;
/** Guarda una sola versión por intervención: la frase llega en trozos y solo cuenta cómo quedó. */
export function rememberHeard(heard:HeardTurn[],turn:number,text:string):void {
  if(!text.trim())return;
  const last=heard.at(-1);
  if(last?.turn===turn)last.text=text;
  else{heard.push({turn,text});if(heard.length>HEARD_TURNS)heard.shift();}
}
/** Lo que se agregó a la misma frase, desde la última palabra que ya estaba (puede haber llegado cortada). */
function added(before:string,after:string):string {
  const a=words(before),b=words(after);
  if(!a||!b.startsWith(a))return a===b?"":b;
  if(a===b)return "";
  return b[a.length]===" "?b.slice(a.length+1):b.slice(a.lastIndexOf(" ")+1);
}
/** Dos frases pueden llegar pegadas («prueba» + «no, espera»). Una sola palabra puede ser la mitad de otra («ma» + «no»). */
function glued(before:string,after:string):string {
  const a=words(before),b=words(after);
  const rest=a&&b.startsWith(a)?b.slice(a.length):"";
  return /^\S+ /.test(rest)?rest:"";
}
/** La misma frase siguió después de que Niza llamó y corrige o niega: «guárdala… pero cambia la pieza».
 * Un dato que solo se agrega no detiene: puede ser la transcripción, que llega algo después que la orden. */
export function correctsMeanwhile(before:string,after:string,tool=""):boolean {
  const extra=added(before,after);
  if(!extra)return false;
  // En lo que se dicta («Recuérdame mañana… que cambie el filtro») esas palabras son contenido: corrige solo lo que empieza corrigiendo.
  return actsOnPrepared(tool)?withdrawsReviewSave(extra)||correction.test(extra):leadsCorrection.test(extra)||leadsCorrection.test(glued(before,after));
}
function changedSince(mark:OrderMark,heard:HeardTurn[],tool:string):boolean {
  if(heard.length>=HEARD_TURNS&&heard[0].turn>mark.turn)return true;
  return heard.some(({turn,text})=>turn>=mark.turn&&changesOrder(turn===mark.turn?added(mark.text,text):text,tool));
}

/** `turn` y `text`, lo oído hasta entonces; `scope`, los cambios de ficha o de tarea. */
export type OrderMark={turn:number;text:string;withdrawals:number;scope:number;at:number};
export const ORDER_ARRIVAL_MS=15_000;
/** `mark` se toma al comenzar la respuesta de Niza; `arrived`, al recibir su llamada. */
export function orderStands(mark:OrderMark,arrived:number,now:{heard:HeardTurn[];withdrawals:number;scope:number},tool=""):boolean {
  return arrived-mark.at<=ORDER_ARRIVAL_MS&&mark.withdrawals===now.withdrawals&&mark.scope===now.scope&&!changedSince(mark,now.heard,tool);
}

// Un «no» que abre la frase, aunque venga con cortesía, o que niega abrir o buscar en cualquier parte de ella.
const anotherPatient=/^(?:(?:por favor|porfa|porfavor|niza|oye|ay|eh|mira|pero|ya|gracias|disculpa|perfecto|bueno|ah|mmm) )*no\b|\bno (?:(?:me|la|lo|le|se|te) )*(?:abr\w+|busq\w+|entr\w+|muestr\w+|quier\w+|sig\w+|hag\w+)\b|\b(?:olvid\w*|dej(?:a|e|emos)(?:l[ao])?|espera\w*|equivo\w*|cancel\w*|otr[ao]s? (?:paciente|ficha|persona)|(?:es[ae]|ella|el) no)\b/;
/** Lo que se sigue oyendo mientras se busca o se abre una ficha casi siempre es la misma orden («…y evoluciona la pieza 22»):
 * no cambia de paciente. La búsqueda se descarta con un «no», una corrección, otra paciente u otra ficha en pantalla. */
export function searchStands(mark:OrderMark,now:{heard:HeardTurn[];scope:number}):boolean {
  if(mark.scope!==now.scope||now.heard.length>=HEARD_TURNS&&now.heard[0].turn>mark.turn)return false;
  return !now.heard.some(({turn,text})=>{
    if(turn<mark.turn)return false;
    const said=words(turn===mark.turn?added(mark.text,text):text);
    return anotherPatient.test(said)||correction.test(said);
  });
}
