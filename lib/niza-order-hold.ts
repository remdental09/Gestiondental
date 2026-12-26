import {withdrawsReviewSave} from "./niza-review-acceptance.ts";

/** Una orden aceptada no se pierde por lo que se oiga después (26-dic-2026, Luis: «Simplifica»).
 *
 * La receta de las 13:14 se bloqueó porque un trozo de voz llegó 0,56 s después de la orden y contó como un turno nuevo.
 * Quedan tres frenos: un «no» o una corrección, otra ficha y no repetir la misma acción. Un ruido, un «gracias», otra orden
 * o una conversación con el paciente no anulan lo que ya se pidió.
 */
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

const amount=/\b(?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veint\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien\w*|\w+cientos|quinientos|mil|lunes|martes|miercoles|jueves|viernes|sabado|domingo|hoy|manana|pasado|mediodia)\b/;
const correction=/\b(?:mejor|perdon|digo|quise decir|en realidad|en vez|me referia|sino|tampoco|anula\w*|elimina\w*|para|alto|deten\w*)\b/;
// Sigue la frase anterior («…a las once», «con dos cajas», «el de Ana»): completa o cambia la orden.
const continues=/^(?:(?:a(?! ver\b)|al|ante|con|del|de(?! acuerdo\b| nada\b)|desde|en|hacia|hasta|para|por(?! favor\b)|sin|sobre|y|e|o|u|que|el|la|los|las|un|una|es|son|solo|tambien|ademas) \w)/;

/** Lo dicho después niega, corrige o completa la orden: hay que atender la versión nueva. */
export function changesOrder(heard:string):boolean {
  const said=words(heard);
  return !!said&&(withdrawsReviewSave(heard)||amount.test(said)||correction.test(said)||continues.test(said));
}

const polite=new Set("por favor porfa porfavor muchas gracias niza listo perfecto genial excelente ya eh mmm em ah".split(" "));
/** Cortesía sin contenido: no abre una orden nueva, así que la misma acción pedida otra vez es una repetición. */
export function onlyCourtesy(heard:string):boolean {
  const said=words(heard);
  return !!said&&said.split(" ").every(word=>polite.has(word));
}

/** `changes` cuenta en la sesión las frases que cambian una orden; `scope`, los cambios de ficha o de tarea. */
export type OrderMark={changes:number;withdrawals:number;scope:number;at:number};
export const ORDER_ARRIVAL_MS=15_000;
/** `mark` se toma al comenzar la respuesta de Niza; `arrived`, al recibir su llamada. */
export function orderStands(mark:OrderMark,arrived:number,now:Omit<OrderMark,"at">):boolean {
  return arrived-mark.at<=ORDER_ARRIVAL_MS&&mark.changes===now.changes&&mark.withdrawals===now.withdrawals&&mark.scope===now.scope;
}
