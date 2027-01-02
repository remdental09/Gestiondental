import { MAX_BUDGET_ITEMS } from "./budget-pricing.ts";

/** Solo examina propuestas de voz. Nunca concede un permiso ni crea otra orden. */
const plain=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
// Normalizar solo las referencias de pieza. No convertir cantidades ni cambiar de nomenclatura.
const numbers="cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve treinta".split(" ");
function toothWords(words:string){
  return words.replace(/\b(pieza|la) (?:numero )?(treinta y (?:uno|una|dos)|[a-z]+)\b/g,(all,lead,value)=>{
    const n=value.startsWith("treinta y ")?(value.endsWith("dos")?32:31):numbers.indexOf(value.replace(/una$/,"uno"));
    return n>0?lead+" "+n:all;
  });
}
const faces=/\b(?:[1-5]|una?|dos|tres|cuatro|cinco)\s+(?:caras?|superficies?)\b/;
const implant=/\bimplantes?\b/;
const crown=/\bcoronas?\b/;
const singleTooth=/^(?:la |el )?(?:\d{1,2}|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veinte|veinti\w+|treinta(?: y \w+)?)$/;

export function voiceQuestion(name:string,args:Record<string,unknown>,text:string,previous:string[],settled:boolean){
  const batch=name==="edit_budget_draft"&&args.operation==="batch"&&Array.isArray(args.changes)
    ?args.changes.slice(0,MAX_BUDGET_ITEMS).map(c=>({treatment:c?.row?.label,where:c?.row?.toothInput})):undefined;
  const words=plain(text);
  const ask=(message:string)=>({blocked:true,executed:false,saved:false,reason:"incomplete_voice_order",message});
  const editing=name==="edit_budget_draft"&&(args.operation==="add"||args.operation==="update");
  const targeted=!!batch||editing||name==="mark_teeth"||name==="open_patient_record"&&!!args.tooth||name==="make_budget";
  if(targeted&&(singleTooth.test(words)||/^(la|pieza|la pieza)$/.test(words))&&!args.confirmationId)
    return ask("Solo llegó un número. Pregunta qué pieza y qué acción quiere antes de continuar.");
  if(name==="structure_clinical_evolution"){
    if(!settled)return ask("Espera a que termine el dictado antes de prepararlo.");
    const lastRequest=words.split(/\b(?:perdon|mejor|quise decir|rectifico|en realidad)\b/).filter(s=>/\b(?:certificado|constancia|evolucion|evoluciona)\b/.test(s)).at(-1)??words;
    if(/\b(certificado|constancia)\b/.test(lastRequest)&&!/\b(?:evoluciona|prepara (?:la )?evolucion|registra (?:en )?(?:la )?evolucion)\b/.test(lastRequest))
      return ask("Se pidió un documento. Revisa el dictado completo y prepara el certificado con structure_document_dictation.");
  }
  const row=args.row as {label?:unknown;toothInput?:unknown}|undefined;
  const items=batch??(editing?[{treatment:row?.label,where:row?.toothInput}]:name==="make_budget"?args.items:undefined);
  if(!Array.isArray(items)||args.confirmationId)return;
  for(const item of items){
    if(!item||typeof item.treatment!=="string")continue;
    const proposed=plain(item.treatment);
    const prior=plain(previous.at(-1)??"");
    if(implant.test(proposed)&&implant.test(words)&&!/(?:\d|\bpieza\b|\bzona\b)/.test(words)&&
       (!item.where||/\b(obturacion|resina|composite|composit|cervical)\b/.test(prior)))
      return ask("Falta vincular la prestación a una pieza. Pregunta cuál y si se agrega o reemplaza la anterior.");
    if(implant.test(proposed) && !crown.test(proposed) &&
       (/^(?:tambien |otro |un )?implantes?$/.test(words)||crown.test(words)&&implant.test(words)||
       !implant.test(words)&&/\bpieza\b/.test(words)&&implant.test(prior)))
      return ask("Aclara si corresponde una corona sobre implante o un implante y en qué pieza. No agregues otra prestación.");
    const tooth=typeof item.where==="string"?toothWords("pieza "+plain(item.where).replace(/^(?:pieza|la) /,"")).match(/\b\d+\b/)?.[0]:undefined;
    const sections=toothWords(words).split(/\b(?:pieza|la)\s+(?=\d+\b)/);
    const local=tooth&&sections.length>2?sections.find(section=>section.split(" ")[0]===tooth)??words:words;
    if(faces.test(proposed)&&!faces.test(local)&&/\b(cervical|oclusal|incisal|vestibular|lingual|palatin[ao])\b/.test(local)
       &&!/\b(mismas caras|misma prestacion|igual que|idem)\b/.test(local))
      return ask("Confirma cuántas caras corresponden a esta pieza. No copies la cantidad de otra prestación.");
  }
}

export function routeDoubt(text:string,previous:string){
  return /^(hola|ola|oral)$/.test(plain(text))&&/\b(comprimidos?|capsulas?|jarabe|dosis|receta|administracion|via)\b/.test(plain(previous));
}
export function unconfirmedRetry(reply:string,calls:readonly string[]){
  const words=plain(reply);
  if(/\b(?:reviso|consulto|compruebo) (?:la |tu )?agenda\b/.test(words))
    return !calls.some(name=>/agenda|appointment/.test(name));
  if(/\bpreparo la evolucion\b/.test(words))return !calls.includes("structure_clinical_evolution");
  if(/\b(?:vuelvo a intentar prepararla|reintento prepararla)\b/.test(words))
    return !calls.some(name=>/structure_|fill_clinical_document|manage_clinical_document/.test(name));
  if(/\b(?:intento desplazarla otra vez|bajo un poco|bajo en la agenda)\b/.test(words))
    return !calls.some(name=>/scroll/.test(name));
  return calls.length===0&&/\b(reintento|lo intento nuevamente|intento .{0,45}otra vez|hago una ultima comprobacion|vuelvo a (intentar|comprobar|revisar))\b/.test(words)
    &&!/\b(no pude|no se pudo|no puedo|no quedo|no se ejecuto|no se realizo)\b/.test(words);
}
