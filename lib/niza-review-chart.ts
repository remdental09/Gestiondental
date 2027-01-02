import {cardsFromChanges} from "./evolution-changes.ts";
import {nizaToothLabel} from "./dental-numbering-preference.ts";
import {parseDisplayedFdi,reviewIssue,type OdontogramChange} from "./dictation/proposal.ts";

/** Evolución y odontograma en dos pasos (27-dic-2026, Luis: «que diga: lo voy a llenar como texto y después me confirma si quieres
 * cambiar el odontograma; así Niza no se confunde»).
 *
 * Antes una sola pregunta mezclaba ambos y cualquier aviso, incluso la hora del control, dejaba todo «solo como texto» sin poder
 * pedir lo contrario. Ahora la evolución se guarda primero y, ya guardada, se pregunta por las piezas que dictó.
 */
type Reviewed=OdontogramChange&{decision:"accepted"|"rejected";toothText:string;incompleteCaries?:boolean};
/** Lo que se dice y se escribe en el segundo paso. `question` vacía: no hay ninguna pieza clara. */
export type ChartStep={items:OdontogramChange[];question:string;needs:string[]};

/** Una petición enviada puede haber escrito aunque falle su respuesta.
 * Solo se libera la reserva si no se intentó ninguna escritura. */
export function chartWriteFailure(writeStarted:boolean,current:()=>boolean){
  if(writeStarted)return {saved:false,verified:false,verificationFailed:true,
    message:"No se pudo comprobar el odontograma. Reléelo antes de repetir."};
  const blocked={saved:false,verified:false,blocked:true,executed:false};
  return current()
    ? {...blocked,retry:true,message:"No se pudo leer la ficha. No se marcó nada."}
    : {...blocked,cancelled:true,message:"La orden o la ficha cambió. No se marcó nada."};
}

export function chartStep(teeth:readonly Reviewed[],chart:Parameters<typeof cardsFromChanges>[1],contradictions:readonly string[]=[]):ChartStep {
  const doubts=new Map<number,string>();
  const doubt=(tooth:number,reason:string)=>{if(!doubts.has(tooth))doubts.set(tooth,reason);};
  const clear:OdontogramChange[]=[];
  for(const item of teeth){
    // Lo que el profesional quitó a mano en la ventana no se vuelve a ofrecer.
    if(item.decision!=="accepted"&&!item.incompleteCaries&&!item.conflict&&!item.advisory)continue;
    const tooth=parseDisplayedFdi(item.toothText);
    if(!tooth)doubt(item.tooth,"falta confirmar la pieza");
    else if(item.kind==="surface"&&!item.surface)doubt(tooth,"falta la cara");
    else if(item.advisory||item.conflict)doubt(tooth,"hay que revisarla en la ficha");
    else if(item.incompleteCaries||reviewIssue({...item,tooth}))doubt(tooth,"falta completar el hallazgo");
    else clear.push({...item,tooth});
  }
  const seen=new Set<string>();
  for(const item of clear){
    const target=[item.kind,item.tooth,item.kind==="surface"?item.surface:""].join(":");
    if(seen.has(target))doubt(item.tooth,"se dictaron dos cosas distintas en el mismo lugar");
    seen.add(target);
  }
  let unplaced=false;
  for(const text of contradictions){
    const named=[...text.matchAll(/\b([1-8])\.([1-8])\b/g)];
    if(!named.length)unplaced=true;
    for(const match of named)doubt(Number(match[1]+match[2]),"contradice lo que ya figura en el odontograma");
  }
  const items=unplaced?[]:clear.filter(item=>!doubts.has(item.tooth));
  const cards=cardsFromChanges(items,chart);
  const lines=cards.map(card=>`pieza ${nizaToothLabel(card.tooth)}, ${[...new Set(card.lines.map(line=>line.after.toLowerCase()))].join(" y ")}${card.review?" (reemplaza lo registrado)":""}`);
  const question=(marks:string)=>`¿Marco en el odontograma: ${marks}?`;
  const names=cards.map(card=>nizaToothLabel(card.tooth));
  const full=question(lines.join("; "));
  return {items,question:!cards.length?"":full.length<=390?full:question(`${cards.length} piezas, ${names.join(", ")}`),
    needs:[...doubts].sort(([a],[b])=>a-b).slice(0,3).map(([tooth,reason])=>`pieza ${nizaToothLabel(tooth)}: ${reason}`)};
}

const spoken=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
/** Contestó que la quiere solo como texto: no se pregunta por el odontograma. */
export const textOnly=(heard:string)=>!/\bno (?:la |lo )?quiero\b/.test(spoken(heard))&&/\b(?:solo|solamente|unicamente) (?:como |el |en )?texto\b|\bsin (?:(?:tocar|modificar|cambiar) )?(?:el )?odontograma\b/.test(spoken(heard));
