import {declinesClinicalWrite} from "./live-voice-confirm.ts";

/** La orden basta (27-dic-2026, Luis: «Niza tiene una excesiva cantidad de confirmaciones»).
 *
 * Lo que agrega o corrige un dato y se puede deshacer se hace con la orden, se relee y Niza dice qué quedó.
 * Conservan una sola pregunta: eliminar, anular o borrar, cobrar y todo lo que mueve dinero, firmar, enviar,
 * permisos del equipo, y guardar una evolución o un examen periodontal, cuyo texto o medidas arma la IA.
 */
type Data=Record<string,unknown>;
const obj=(value:unknown):Data=>value&&typeof value==="object"&&!Array.isArray(value)?value as Data:{};
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();

const recordChanges:Record<string,ReadonlySet<string>>={
  manage_implant_record:new Set(["create","update","stage","note","linkImage"]),
  manage_patient_image:new Set(["update"]),
  manage_clinical_document:new Set(["update","replace"]),
  manage_periodontal_reading:new Set(["update"])
};
/** Corregir o agregar en una ficha ya identificada. */
export const recordOrderIsEnough=(name:string,args:Data)=>!!recordChanges[name]?.has(String(args.operation));

const specialtyChanges=new Set(["create","update","add_session","add_control","update_plan","update_diagnosis","update_control","update_session",
  "create_template","update_template","create_link","create_folder"]);
/** Finanzas (`manage_patient_finance`) nunca entra: corrige pagos, cuotas y enlaces de cobro. */
export const specialtyOrderIsEnough=(name:string,args:Data)=>name==="manage_specialty_record"&&specialtyChanges.has(String(args.operation));

/** Bloquear un horario una vez no cancela ni mueve citas y se puede liberar. Una serie sí se pregunta. */
export const blockOrderIsEnough=(name:string,args:Data)=>name==="create_agenda_block"&&(args.repeat===undefined||args.repeat===null||args.repeat==="none")&&
  ["boxName","day","start","end"].every(key=>typeof args[key]==="string"&&!!(args[key] as string).trim());

const verb=/\b(?:marca|anota|agrega|registra|deja|cambia|actualiza|pinta|pon|pone)(?:r|me|le|l[ao]s?)*\b/;
const pointed=/\b(?:marca|pinta)(?:me|le)?l[ao]s?\b/;
const tooth=/\d|\b(?:piezas?|dientes?|muelas?|(?:pre)?molar(?:es)?|incisivos?|caninos?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veint\w+|treinta|cuarenta)\b/;
const chart=/\bodontograma\b/;
/** Las últimas palabras que se conservan de una sesión: la orden puede venir una o dos frases antes («guárdala y marca la 16» … «sí»). */
const RECENT=4;
/** Se le oyó pedir la marca. Lo dicho sobre una evolución no cuenta, salvo que nombre el odontograma. */
export function orderedChart(heard:string[]):boolean {
  const recent=heard.filter(text=>text.trim()).slice(-RECENT);
  const open=recent.some(text=>chart.test(words(text)));
  for(const text of [...recent].reverse()){
    if(declinesClinicalWrite(text))return false;
    const said=words(text);
    if(/\bevolucion/.test(said)&&!chart.test(said))continue;
    // Con el odontograma como tema, «la 14 corona» ya es la orden.
    if(pointed.test(said)||verb.test(said)&&(tooth.test(said)||chart.test(said))||open&&tooth.test(said))return true;
  }
  return false;
}
/** «Sana», «no examinada» y quitar un estado borran lo que había. */
const erases=(args:Data)=>{
  const condition=obj(args.finding).condition;
  return args.remove===true||args.status==="Sin hallazgos"||condition==="sound"||condition==="not_examined";
};
/** Marcar piezas que el profesional pidió. Si no se le oyó pedirlo, o si borra un hallazgo, se pregunta una vez. */
export const chartOrderIsEnough=(actions:{args:Data}[],heard:string[])=>
  actions.length>0&&!actions.some(action=>erases(action.args))&&orderedChart(heard);
