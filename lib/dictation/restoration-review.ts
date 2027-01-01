import type { DictationProposal, OdontogramChange, OdontogramSurface } from "./proposal.ts";
import { fdiToChile, formatFdiTooth } from "../tooth-numbering.ts";
import { itemStatus, itemTeeth, normalizeSurfaces } from "../budget-plans.ts";
import { suggestCode, type OpenBudget } from "../evolution-lines.ts";

export function performedRestorations(proposal:DictationProposal) {
  return (proposal.items??[]).filter(i=>i.kind==="realizado" && i.category==="obturacion" && i.tooth!==null);
}

const fold=(text:string)=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\d]+/gu," ").trim();

// Una obturación previa puede compartir pieza con la de hoy, pero no la evidencia.
export function performedFaces(proposal:DictationProposal){
  const acts=performedRestorations(proposal);
  return proposal.odontogram.filter(c=>{
    if(c.finding?.condition!=="restored"||c.kind!=="surface"||!c.surface||c.underCrown)return false;
    const candidates=acts.filter(a=>a.tooth===c.tooth);
    if(candidates.length!==1)return false;
    const act=candidates[0];
    const quote=fold(act.evidence);
    const evidence=fold(c.evidence||c.sourceText);
    if(quote && evidence && quote===evidence)return true;
    if(act.surfaces.length)return act.surfaces.includes(c.surface);
    if(!quote||!evidence||Math.min(quote.length,evidence.length)<12)return false;
    return quote.includes(evidence)||evidence.includes(quote);
  });
}

// Solo completar una línea inequívoca de la misma pieza. No transferir caras entre actos.
export function reconcileRestoration(proposal:DictationProposal, text:string):DictationProposal {
  const done=performedRestorations(proposal);
  if(!done.length || !proposal.evolution)return proposal;
  const performed=performedFaces(proposal);
  const items=proposal.items?.map(item=>{
    if(!done.includes(item)||item.surfaces.length||done.filter(d=>d.tooth===item.tooth).length!==1)return item;
    const same=performed.filter(c=>c.tooth===item.tooth);
    if(!same.length||same.some(c=>c.advisory||c.conflict||c.underCrown||!c.surface))return item;
    const surfaces=[...new Set(same.map(c=>c.surface!))];
    if(surfaces.length!==same.length||new Set(same.map(c=>c.finding?.restorationMaterial)).size>1)return item;
    return {...item,surfaces};
  });
  let body=proposal.evolution.body;
  // Conservar la frase literal sin calcular dosis ni completar concentración o vasoconstrictor.
  const mention=text.match(/\bcon\s+((?:un|uno|dos|tres|cuatro|cinco|\d+(?:[.,]\d+)?)\s+(?:tubos?|carpules?|cartuchos?)\s+de\s+(?:lido|mepiva|arti|prilo|bupiva)ca[ií]na\b(?:\s+al\s+\d+(?:[.,]\d+)?\s*%)?)[.!]?\s*$/iu);
  // Solo un acto afirmado, con la anestesia inmediatamente después de la pieza.
  // Si hay otra cláusula, no atribuir al procedimiento de hoy lo que se dice después.
  const prefix=mention?text.slice(0,mention.index).trim():"";
  const direct=/^(?:niza[,\s]+)?(?:hoy\s+)?(?:hice|realic[eé]|se realiz[oó]|se realiza|obtur[eé]|restaur[eé])\s+(?:(?:una?|la|obturaci[oó]n|restauraci[oó]n|de|con|composite|resina|compuesta|amalgama|vidrio|ion[oó]mero|cara|superficie|mesial|distal|oclusal|ocluso[- ]?(?:mesial|distal)|mesio[- ]?oclusal|vestibular|palatina|lingual|incisal|y|en)\s+)*(?:pieza|diente|fdi)\s+(?:fdi\s+)?\d{1,2}(?:[.]\d)?\s*,?$/iu;
  if(mention && direct.test(prefix) && !/ca[ií]na\b|anest[eé]si|carpul|cartucho|\btubos?\b/iu.test(body)
    && done.length===1 && performed.some(c=>c.tooth===done[0].tooth && c.finding?.condition==="restored" && !c.advisory && !c.conflict)){
    body="Anestesia\n"+mention[1].trim()+".\n\n"+body;
  }
  return {...proposal,items,evolution:{...proposal.evolution,body}};
}

const faceNames:Record<OdontogramSurface,string>={O:"oclusal",M:"mesial",D:"distal",V:"vestibular",P:"palatina"};
export function restorationReview(changes:OdontogramChange[],budgets:OpenBudget[]){
  const groups=new Map<number,OdontogramChange[]>();
  for(const c of changes){
    if(c.kind!=="surface"||!c.surface||c.finding?.condition!=="restored"||c.underCrown)continue;
    const group=groups.get(c.tooth)??[];
    group.push(c);groups.set(c.tooth,group);
  }
  return Array.from(groups,([tooth,group])=>{
    const surfaces=[...new Set(group.map(c=>c.surface!))];
    const faces=surfaces.map(f=>f==="O"&&tooth%10<=3?"incisal":f==="P"&&[3,4,7,8].includes(Math.floor(tooth/10))?"lingual":faceNames[f]);
    const materials=[...new Set(group.map(c=>c.finding?.restorationMaterial||"Sin especificar"))];
    const material=materials.length===1?materials[0]:"";
    const known=material==="Resina compuesta"||material==="Amalgama"||material==="Vidrio ionómero";
    const code=known?suggestCode("obturacion",tooth,surfaces,material):undefined;
    const matches=budgets.flatMap(b=>b.items.flatMap((row,index)=>{
      const status=itemStatus(row);
      if(!itemTeeth(row).includes(tooth)||!["pendiente","iniciada"].includes(status))return [];
      if(row.surfaces?.length && normalizeSurfaces(row.surfaces).join("")!==normalizeSurfaces(surfaces).join(""))return [];
      if(row.code && code ? row.code!==code : !/resina|composite|restauraci[oó]n|obturaci[oó]n|amalgama|ion[oó]mero/i.test(row.label))return [];
      if(!row.code && /(?:una|1) (?:cara|superficie)|\bsimple\b/i.test(row.label)&&surfaces.length!==1)return [];
      if(!row.code && /(?:dos|2) (?:caras|superficies)/i.test(row.label)&&surfaces.length!==2)return [];
      if(!row.code && /(?:tres|3) (?:caras|superficies)/i.test(row.label)&&surfaces.length!==3)return [];
      if(!row.code && known && ((/amalgama/i.test(row.label)&&material!=="Amalgama")||(/resina|composite/i.test(row.label)&&material!=="Resina compuesta")||(/ion[oó]mero/i.test(row.label)&&material!=="Vidrio ionómero")))return [];
      return [{folio:b.id,index,label:row.label,status}];
    }));
    return {tooth,chile:fdiToChile(tooth),fdi:formatFdiTooth(tooth),faces,materials,matches};
  });
}

// La pregunta de etiología queda visible. No representa un diagnóstico ni invalida las caras explícitas.
export function optionalRestorationQuestions(proposal:DictationProposal){
  const performed=performedRestorations(proposal);
  return (proposal.diagnosisPrompts??[]).filter(prompt=>
    prompt.procedure==="restauración" && performed.some(item=>item.tooth===prompt.tooth && item.surfaces.length) &&
    performedFaces(proposal).some(c=>c.tooth===prompt.tooth && c.kind==="surface" && c.finding?.condition==="restored" && !c.advisory && !c.conflict));
}
