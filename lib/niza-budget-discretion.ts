import {normalizeSpokenThousands} from "./budget-spoken-numbers.ts";
import {spokenPesos} from "./live-budget.ts";
import {registeredQuestion} from "./live-voice-confirm.ts";

export const discreetInstruction="Presupuestos por voz: nunca digas ni repitas importes, descuentos o totales. Solo indica valor asignado o pendiente. Ofrece mantener, cambiar o revisar después sin interrumpir.";
const financial=/^(?:price|priceInput|unitPrice|amount|net|total|totals|subtotal|gross|discount|discountPercent|balance|paid|pendingAmount|remaining|fee|cost|value|totalAmount|totalPaid|totalDue|priceText|unitCost|sum|debt|netAmount|saldo|monto|valor|precio)$/i;
const money=/(?:[$]\s*|CLP\s*)\d[\d., ]*|\b\d[\d.,]*\s*(?:mil(?:l[oó]n(?:es)?)?|lucas?|pesos|clp|k)\b|\b\d{1,3}(?:[.,]\d{3})+\b|\b\d{4,}\b|\d+(?:[.,]\d+)?\s*%/gi;
const wordsMoney=/\b(?:(?:un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veinti\w+|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|[a-z]+cientos|quinientos|y)\s+)+(?:mil(?:l[oó]n(?:es)?)?|lucas?|pesos)\b/gi;
const privateText=(s:string)=>s.replace(wordsMoney,"[valor reservado]").replace(/\s*\(en tu arancel:[^)]*\)/gi,"").replace(money,"[valor reservado]");
// El folio y la dirección son parte de la pregunta que el profesional debe reconocer.
// Conservar exclusivamente la pregunta de envío registrada por SpeakDent.
function mailQuestion(source:unknown,text:unknown){
  if(!source||typeof source!=="object"||typeof text!=="string")return false;
  const q=source as Record<string,unknown>;
  return q.needsVoiceConfirmation===true&&q.question===text&&typeof q.confirmationId==="string"&&
    !!registeredQuestion("send_budget_email",q.confirmationId,text);
}
function project(v:unknown):unknown{
  if(Array.isArray(v))return v.map(project);
  if(!v||typeof v!=="object")return typeof v==="string"?privateText(v):v;
  const row=v as Record<string,unknown>;
  const out:Record<string,unknown>={};
  for(const [key,value] of Object.entries(row)){
    if(financial.test(key)||["state","notes","summary","detail","area"].includes(key))continue;
    if((key==="question"&&mailQuestion(row,value))||(key==="nextQuestion"&&mailQuestion(row.mailReview,value))){
      out[key]=value;
      continue;
    }
    if(key==="message"&&typeof value==="string"&&typeof row.question==="string"&&
       value.includes("«"+row.question+"»")&&mailQuestion(row,row.question)){
      // La respuesta directa también cita la pregunta dentro de las instrucciones.
      out[key]=value.split("«"+row.question+"»").map(privateText).join("«"+row.question+"»");
      continue;
    }
    if(/Ids$/.test(key)&&Array.isArray(value)&&value.every(id=>typeof id==="string"||typeof id==="number")){
      out[key]=value;
      continue;
    }
    out[key]=/^(?:id|key|code|revision|operationId|confirmationId|draftId|tariffKey|status|reason|action|.*Ids?|.*Ref)$/i.test(key)&&typeof value==="string"?value:project(value);
  }
  if("price" in row||"amount" in row||"unitPrice" in row)out.hasAssignedPrice=Number(row.unitPrice??row.price??row.amount)>0;
  if(typeof row.summary==="string"&&Array.isArray(out.rows)){
    out.summary=out.rows.map(r=>[r.treatment,r.where,r.hasAssignedPrice?"con valor asignado":"con valor pendiente"].filter(Boolean).join(", ")).join(". ");
  }
  return out;
}
// La ficha, el editor y los comprobantes conservan los montos. Solo se proyecta la respuesta del canal hablado.
export function discreetBudgetOutput(raw:string){
  try{
    const data=project(JSON.parse(raw));
    return JSON.stringify(data&&typeof data==="object"&&!Array.isArray(data)?{...data,voiceGuidance:discreetInstruction}:data);
  }catch{return JSON.stringify({message:"Revisa el resultado en pantalla.",voiceGuidance:discreetInstruction});}
}

export function dictatedAmount(price:unknown,order:string){
  const value=typeof price==="number"?price:typeof price==="string"?spokenPesos(price):null;
  if(value===null||/\b(?:no|nunca|tampoco|sin|cancel[ao]|espera)\b/i.test(order))return false;
  order=normalizeSpokenThousands(order);
  // Evita reconocer solo el prefijo de un monto compuesto. Conserva las demás prestaciones.
  order=order.replace(/\b\d+\s+mil\s+(?:y\s+)?(?:\d{1,3}|cien(?:to)?|[a-z]+cientos|quinientos|veinti\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\b(?=\s*(?:pesos\b|clp\b|$|[,;.!?](?!\d)))/g," ");
  order=order.replace(/\bde\s+\$?\s*\d+(?:[.,]\d+)*\s*(?:mil|lucas?|pesos)?\s+a\s+(?=\$?\s*\d)/g,"precio ");
  const amounts=order.match(/\b(?:un|\d+(?:[.,]\d+)*)\s*(?:mill[oó]n(?:es)?(?: y medio| \d+ mil)?|mil|lucas?|k|pesos|clp)?\b/gi)??[];
  return amounts.some(token=>{
    if(spokenPesos(token.trim())!==value)return false;
    const start=order.indexOf(token);
    const before=order.slice(0,start).trim();
    if(/(?:c[oó]digo|folio|ficha|paciente|rut|tel[eé]fono|prestaci[oó]n)\s*$/i.test(before)&&/^\d+$/.test(token.trim()))return false;
    if (/\b(?:codigo|folio|ficha|paciente|rut|telefono|prestacion)\s+(?:a|en)$/.test(before)) return false;
    if (/\b(?:a|en)$/.test(before) && /^(?:\d{1,3}(?:\.\d{3})+|\d{4,})$/.test(token.trim()) &&
      (token.includes(".")||/\b(?:precio|valor|cobra\w*|arancel|cambia\w*|deja\w*|ajusta\w*|corrige\w*|pon\w*)\b/.test(before))) return true;
    return /[a-záéíóú]/i.test(token)||/(?:\$|\bpor|\bprecio|\bvalor|\bcobra|\bcuesta|\bcobrale|\basigna|\bcambial[oa] a)$/i.test(before)||
      (!before&&/^(?:[.,\s]*(?:y )?gu[aá]rdalo)?[.! ]*$/i.test(order.slice(start+token.length)));
  });
}

// La sola presencia de una clave en la edición no pide recalcular el valor.
export function requestsTariffPrice(text:string){
  const words=normalizeSpokenThousands(text);
  if(/[¿?$%]|\d[\s.,]\d{3}|\b(?:si|no|sin|nunca|espera|cancela|pero|mejor|mil|millones?|lucas?|pesos|clp|\d{4,}|\d+k|consulta\w*|cuanto|cuesta|dime|muestra\w*|compara\w*|revisa\w*|mant[ée]n|conserva\w*|antes|despues|cuando)\b/.test(words))return false;
  const order=words.trim().replace(/^(?:niza[,\s]+)?(?:por favor[,\s]+)?/,"");
  if(/^segun (?:el |mi |tu )?arancel(?: por favor)?[.!]*$/.test(order))return true;
  if(/\b(?:referencia|referencial|ejemplo|orientativo|propuesta|sugerencia)\b/.test(order))return false;
  return /\b(?:usa|aplica|pon|restaura|recupera|vuelve a|vuelve al) (?:el |mi |tu )?(?:(?:precio|valor) (?:del |de mi |de tu )?)?arancel\b/.test(order)||
    /\b(?:cambia\w*|deja\w*|ajusta\w*) (?:el |su )?(?:precio|valor) (?:al |segun (?:el |mi |tu )?)arancel\b/.test(order);
}

// Un parcial incompleto solo permite proponer el valor en el borrador.
// La orden de guardar, la revisión y el destinatario se comprueban aparte.
export function priceDecision(price:unknown,text:string,final:boolean,prices:unknown[]=[price]){
  let words=normalizeSpokenThousands(text);
  const value=typeof price==="string"?spokenPesos(price):price;
  if(/\bsi\s+/i.test(text.trim())||/\b(?:o|u)\s+\$?\s*\d|\bsi (?:cambia\w*|corrig\w*|pongo|ponemos|dejo|dejamos)\b/.test(words)||
    /[¿?]/.test(text)&&!/\b(?:puedes|podrias)\s+(?:cambiar|poner|dejar|ajustar)\b/.test(words))return "conflict";
  // Una petición de corrección completa es distinta de una autocorrección
  // durante el dictado. «Corrige» no otorga permiso ni escoge entre dos montos.
  if(final&&prices.length>=1&&!/[¿?]/.test(text)){
    words=words.replace(/^\s*(?:niza[,\s]+)?(?:por favor[,\s]+)?(?:corrige(?:me|lo|la)?|rectifica(?:me|lo|la)?)\b/,"cambia");
    if(prices.length===1&&/\b(?:cambia\w*|deja\w*|pon\w*|asigna\w*|cobra\w*|ajusta\w*)\b/.test(words))
      words=words.replace(/\bsin (?:usar |aplicar )?(?:el |mi )?arancel\b/," ");
    text=words;
  }
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0||
    /\b(?:no|nunca|tampoco|sin|cancel\w*|esper\w*|alto|deten\w*|mejor|corrig\w*|perdon|rectific\w*|quise decir|en vez de)\b/.test(words))return "conflict";
  if(/\b(?:arancel|segun tu arancel|segun mi arancel)\b/.test(words)&&!dictatedAmount(price,text))return "conflict";
  // Detectar alternativas incluso sin «mejor». En una lista cada importe
  // distinto debe tener una fila correspondiente en la misma propuesta.
  const requested=prices.map(p=>typeof p==="string"?spokenPesos(p):p);
  const amounts=words.match(/\b(?:un|\d+(?:[.,]\d+)*)\s*(?:millones?|millon)(?: y medio| \d+ mil)?\b|\b\d+(?:[.,]\d+)*\s*(?:mil|lucas?|pesos|k|clp)\b|\b(?:\d{4,}|\d{1,3}(?:[.]\d{3})+)\b/g)??[];
  if(amounts.some(raw=>{
    const amount=spokenPesos(raw);
    return amount!=null&&!requested.includes(amount)&&dictatedAmount(amount,text);
  }))return "conflict";
  if(dictatedAmount(price,text))return "confirmed";
  if(final||value<1000||/\b(?:\d{4,}|\d+(?:[.,]\d+)*\s*(?:mil|millones?|millon|k|lucas?|pesos|clp)|\d{1,3}[.]\d{3})\b|\$\s*\d/.test(words))return "conflict";
  return "proposed";
}
