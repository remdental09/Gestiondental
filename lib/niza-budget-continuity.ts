import {normalizeSpokenThousands} from "./budget-spoken-numbers.ts";
import {priceDecision} from "./niza-budget-discretion.ts";
import {spokenPesos} from "./live-budget.ts";

type Data=Record<string,unknown>;
const plain=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const pesos=(v:unknown)=>typeof v==="number"?v:typeof v==="string"?spokenPesos(v):null;
export function budgetStatusOnly(text:string){
  // La respuesta puede venir pegada a preguntas de seguimiento. Ninguna
  // combinación de estas consultas constituye una orden de editar o guardar.
  const words=plain(text);
  const question=/\b(?:estamos listos?|estas ahi|esta(?: todo)? listo|quedo(?: listo| guardado| actualizado)?|terminaste|(?:lo )?(?:hiciste|cambiaste|editaste|guardaste|modificaste)|me escuchas|te escucho|algun problema|hay algun problema|como va|todo bien)\b/g;
  return question.test(words)&&!words.replace(question," ").replace(/\b(?:si|niza|o no|estamos|ya|hola|y|el (?:presupuesto|borrador|cambio|plan|valor|precio))\b/g,"").trim();
}
export const budgetMutation=(name:string)=>["edit_budget_draft","make_budget","save_budget_draft","discard_budget_draft",
  "apply_budget_protocol","open_budget_draft","resume_budget_draft"].includes(name);

export function batchPrices(args:Data):unknown[]{
  if(args.operation!=="batch"||!Array.isArray(args.changes))return [];
  return args.changes.flatMap(c=>{
    const row=c?.row;
    return row&&typeof row==="object"?["unitPrice","priceInput"].filter(k=>k in row).map(k=>row[k]):[];
  });
}

type Context={scope:number;screen:unknown;turn:number;now:number};
const single=(input:Data)=>Array.isArray(input.items)&&input.items.length===1?input.items[0] as Data:undefined;
function key(row:Data){
  if(!row||typeof row.treatment!=="string"||!row.treatment.trim()||row.index!=null)return;
  return JSON.stringify(Object.keys(row).sort().filter(k=>k!=="price").map(k=>
    [k,k==="treatment"?String(row[k]).trim().toLowerCase():row[k]]));
}

// Solo durante la llamada de voz. Recordar la orden no concede un permiso:
// la continuación debe traer el mismo importe, la misma prestación y destino.
export function pendingDictation(input:Data,result:Data,text:string,ctx:Context){
  const row=single(input),identity=row&&key(row);
  if(!row||!identity||input.save||input.budgetId!=null||input.priceReview||input.discountPercent!=null||
      typeof input.patientId!=="number"||ctx.screen!=null&&ctx.screen!==input.patientId||
      result.saved||result.uncertain||result.verificationFailed||result.blocked||
      result.patientId!=null&&result.patientId!==input.patientId||
      input.draftId!=null&&result.draftId!=null&&result.draftId!==input.draftId)return;
  const draftId=result.draftId??input.draftId,revision=result.revision??input.revision;
  const targets=result.targetsByInput;
  let index:number|undefined;
  if(result.ok===true&&!result.notAdded&&row.price==null&&result.patientId===input.patientId&&
      typeof result.draftId==="string"&&result.draftId&&typeof result.revision==="string"&&
      Array.isArray(targets)&&targets.length===1&&Array.isArray(targets[0])&&targets[0].length===1&&
      Number.isSafeInteger(targets[0][0])&&targets[0][0]>=0&&row.priceIsTotal!==true){
    // El servidor ya resolvió la tarifa o dejó la prestación sin precio. Nunca
    // volver a agregarla: la revisión devuelta vincula el único índice válido.
    index=targets[0][0];
  }else{
    if(result.added||result.updated||!Array.isArray(result.notAdded)||result.notAdded.length!==1||
       typeof result.notAdded[0]?.treatment!=="string"||
       result.notAdded[0].treatment.trim().toLowerCase()!==String(row.treatment).trim().toLowerCase()||
       input.revision!=null&&revision!==input.revision)return;
    if(draftId?typeof draftId!=="string"||!revision:input.target!=="nuevo"||result.changed!==false)return;
  }
  return {...ctx,identity,draftId,revision,index,patientId:input.patientId,title:input.title,text,price:row.price};
}
export type PendingDictation=ReturnType<typeof pendingDictation>;
export function continuedDictation(prior:PendingDictation,input:Data,text:string,ctx:Context){
  if(!prior||ctx.now-prior.now>20000||ctx.now<prior.now||prior.turn+1!==ctx.turn||
     !(prior.scope===ctx.scope&&prior.screen===ctx.screen||
       prior.screen==null&&prior.scope+1===ctx.scope&&ctx.screen===prior.patientId&&prior.draftId&&prior.index!=null)||
     input.patientId!==prior.patientId||
     input.save||input.priceReview||input.allowUndefinedValues||input.budgetId!=null||input.discountPercent!=null||
     input.title!=null&&input.title!==prior.title||input.draftId!==prior.draftId||input.revision!==prior.revision||
     input.confirmationId||
     !/^(?:niza )?(?:por favor|gracias|intentalo(?: de nuevo| otra vez)?|vuelve a intentarlo|reintenta)(?: por favor)?(?: niza)?$/.test(plain(text)))return;
  const edit=input.operation==="update";
  if(edit&&(prior.index==null||input.index!==prior.index||!input.row||typeof input.row!=="object"||
      Object.keys(input.row).length!==1||input.title!=null||input.notes!=null))return;
  const patch=edit?input.row as Data:undefined;
  const row=single(input);
  if(!edit){
    if(input.target!==(prior.draftId?"en_curso":"nuevo")||!row||input.operation!=null)return;
    const byIndex=prior.index!=null&&row.index===prior.index&&Object.keys(row).every(k=>k==="index"||k==="price");
    if(!byIndex&&key(row)!==prior.identity)return;
  }
  const price=patch?patch.unitPrice??patch.priceInput:row?.price;
  if(pesos(price)==null||prior.price!=null&&pesos(price)!==pesos(prior.price)||
     priceDecision(price,prior.text,false)!=="confirmed")return;
  if(!edit&&prior.index!=null){
    input.items=[{index:prior.index,price}];
    delete input.title;
  }
  // No reubicar la edición en una revisión posterior aunque la fila se parezca.
  if(prior.draftId)input.priceReview=true;
  return prior.text;
}

// Detectar contradicciones explícitas entre etiqueta y valor. Una referencia
// ambigua por nombre nunca sustituye al índice ni permite reordenar un lote.
export function contradictsNamedPrice(input:Data,labels:string[],text:string){
  if(input.operation!=="batch"||!Array.isArray(input.changes)||!labels.length)return false;
  const words=normalizeSpokenThousands(text);
  const names=labels.map(plain);
  for(const change of input.changes){
    const row=change?.row, label=names[change?.index];
    if(!label||!row||names.indexOf(label)!==names.lastIndexOf(label))continue;
    const actual=pesos(row.priceInput??row.unitPrice);
    if(actual==null)continue;
    const stated=new RegExp("(?:^|\\b)"+label+" (?:a|en|por) [$]?([0-9]+(?:[.,][0-9]+)*(?: (?:mil|lucas?|pesos|clp))?)\\b").exec(words);
    if(stated){
      const amount=spokenPesos(stated[1]);
      if(amount!=null&&amount!==actual)return true;
    }
    if(/\bsolo\b/.test(words)&&names.some(other=>other&&other!==label&&
       new RegExp("\\bsolo (?:el |la )?"+other+" (?:a|en|por) [$]?\\d").test(words)))return true;
  }
  return false;
}
