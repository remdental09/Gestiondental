import { numberRuns } from "./dictation/spoken.ts";
import { orderNumbering, spokenToDigits, whereFromSpeech } from "./quick-budget.ts";
import type { ToothNumbering } from "./tooth-numbering.ts";

const plain=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ,;.!?$]+/g," ");
const crown=/\b(?:coronas?|pfu|protesis fijas? unitarias?)\b/;
export const crownVariants=[/\bsustitu\w*/,/\bimplantes?\b/,/\b(?:provisori|provisional)\w*/,/\bmaryland\b/,/\bretiro\b/,/\bremocion\b/,/\breparacion\b/,/\brecementacion\b/,/\bcontrol (?:de (?:la |una )?)?(?:coronas?|pfu|protesis fija unitaria)\b/,/\bprueba (?:de (?:la |una )?)?(?:coronas?|pfu|protesis fija unitaria)\b/];
export const crownMaterials=[/\b(?:zirconi|circoni)\w*\b/,/\bdisilicato\b/,/\bmetal\s+(?:ceramic\w*|porcelana)\b/,/\bceromero\b/,/\bresina hibrid\w*\b/,/\bacero\b/,/\b(?:libre de metal|sin metal)\b/,/(?<!metal\s)\bporcelana\b/];
const natural=/\b(?:dientes? natural(?:es)?|soporte dentario|dentosoportad\w*|(?:corona(?: fija)?(?: unitaria)?|pfu|protesis fija unitaria) natural)\b/;
export const isCrownTreatment=(s:string)=>crown.test(plain(s));

/** Una mención negada o descartada no es evidencia de que el profesional pidió la variante. */
export function assertedCrownTerm(text:string, term:RegExp):boolean {
  const s=plain(text);
  for(const m of s.matchAll(new RegExp(term.source,"g"))){
    const before=s.slice(0,m.index).split(/[,;.!?]/).at(-1)??"";
    if(!/\b(?:no|sin|ni|nunca|tampoco)\s+(?:(?:de|del|sobre|en|un|una|la|el|lo|los|las|le|es|sea|ser|quiero|queremos|quiere|pongas|poner|hagas|hacer|corona|protesis|fija|unitaria|pfu|que|necesito)\s+){0,6}$/.test(before))return true;
  }
  return false;
}

/** No interpretamos una transcripción parcial como autorización; solo detectamos un dato agregado por el modelo.
 * Un turno que solo pone valor o elige una opción anterior (sin nombrar la corona) conserva su ruta normal.
 */
export function crownVariantMismatch(text:string, items:unknown, numbering:ToothNumbering|null=null):boolean {
  const said=plain(text);
  if(!Array.isArray(items)||!crown.test(said))return false;
  const crownCount=[...said.matchAll(new RegExp(crown.source,"g"))].length;
  const qualifiers=[...crownVariants,...crownMaterials,natural];
  const rowNumberings=orderNumbering(items.map(item=>item&&typeof item==="object"&&typeof item.where==="string"?item.where:"boca completa"),numbering??"fdi");
  const refs=(s:string,system:ToothNumbering=numbering??"fdi")=>{
    s=spokenToDigits(s,system);
    let location=s;
    const runs=numberRuns(s);
    for(let i=runs.length-1;i>=0;i--){
      const run=runs[i],previous=runs[i-1];
      const before=s.slice(previous?.end??0,run.start),after=s.slice(run.end);
      const begins=/^\s*$/.test(before)||/\b(?:pieza|piezas|diente|dientes|la|las|en|fdi|chilena|chile|nacional)\s*$/i.test(before);
      const continues=!!previous&&/^\s*(?:,|y|e|o|a|al|hasta|-)\s*(?:(?:la|pieza)\s+)?$/i.test(before);
      const ends=/^\s*(?:$|[;,]|(?:y|e|o|a|al|hasta|con|por|durante|precio|valor)\b)/i.test(after);
      if(!(begins||continues)||!ends)location=location.slice(0,run.start)+location.slice(run.end);
    }
    return whereFromSpeech(location,system).teeth.map(String);
  };
  const range=(s:string)=>/\b(?:a|al|hasta)\b|[-–—]/i.test(s);
  // La numeración compacta depende de la preferencia del profesional. No la
  // equiparamos a FDI sin conocer esa configuración.
  const ambiguousNumber=(s:string)=>{
    if(numbering!==null||/\b(?:fdi|chile|chilena|nacional|internacional)\b/i.test(s))return false;
    const rest=s.replace(/\b[1-8]\.[1-8]\b/g," ");
    return /\b\d{1,2}\b/.test(rest)||numberRuns(rest).some(run=>run.spoken);
  };
  const ambiguousZone=(s:string)=>whereFromSpeech(s,"fdi").zones.length>0||whereFromSpeech(s,"chile").zones.length>0;
  // Un tratamiento no coronario nombrado literalmente en otra fila delimita su propia
  // cláusula, incluso si el catálogo no conoce ese tipo de prestación.
  const generic=new Set(["para","dental","dentales","pieza","piezas","adulto","adultos","sobre","tratamiento","prestacion","procedimiento","fija","fijo","fijas","fijos","total","temporal","temporales","parcial","parciales"]);
  const words=(s:string)=>(plain(s).match(/\b[a-z]{4,}\b/g)??[]).filter(w=>!generic.has(w)).map(w=>w==="remocion"?"retiro":w);
  const quantityMatches=(item:{treatment:string;quantity?:unknown},clause:string)=>{
    if(item.quantity===undefined||item.quantity===1)return true;
    if(typeof item.quantity!=="number"||!Number.isFinite(item.quantity)||item.quantity<=0)return false;
    const first=words(item.treatment)[0];
    if(!first)return false;
    return numberRuns(clause).some(run=>{
      if(run.value!==item.quantity)return false;
      if(/\b(?:no|nunca|ni|sin)\b/i.test(clause.slice(0,run.start).split(/[;,.!?]/).at(-1)??""))return false;
      const after=plain(clause.slice(run.end)).trim();
      if(first==="retiro")return /^(?:retiros?|remocion(?:es)?)\b/.test(after);
      return after.startsWith(first);
    });
  };
  // Un adjetivo o un material no identifica una prestación. Para otras
  // expresiones se conserva la duda y se pide aclaración.
  const identifiesProcedure=(name:string)=>{
    const normalized=plain(name).trim();
    if(/^(?:limpieza|profilaxis|ferula|blanqueamiento|obturacion)\b/.test(normalized))return true;
    const action=/^(?:retiro|remocion|reparacion|recementacion)\s+(?:de|del)\s+(.+)$/.exec(normalized);
    if(!action)return false;
    let object=action[1]??"";
    for(const qualifier of qualifiers)object=object.replace(new RegExp(qualifier.source,"g")," ");
    return words(object.replace(/\bacrilic\w*\b/g," ")).length>0;
  };
  const otherNames=items.flatMap(item=>item&&typeof item==="object"&&typeof item.treatment==="string"&&!crown.test(plain(item.treatment))?[plain(item.treatment).trim()]:[])
    .filter(name=>words(name).length>=2&&identifiesProcedure(name));
  const escaped=otherNames.map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/\s+/g,"\\s+"));
  const boundaries=escaped.length?new RegExp("(?:,\\s*|\\b(?:y|tambien|ademas)\\s+)(?=(?:(?:un|una|otro|otra)\\s+)?(?:"+escaped.join("|")+")\\b)","g"):null;
  const procedureStart="(?:(?:un|una|otro|otra)\\s+)?(?:"+[...escaped,"coronas?","pfu","protesis","implante","exodoncia","control","resina","carilla","endodoncia","incrustacion"].join("|")+")\\b";
  const nextProcedure=new RegExp(";|,\\s*(?="+procedureStart+")|\\b(?:y|tambien|ademas)\\s+(?="+procedureStart+")");
  let inconsistentSeparate=false;
  let separated=boundaries?said.replace(boundaries,(separator,offset)=>{
    const next=said.slice(offset+separator.length).split(nextProcedure)[0]??"";
    const phrase=next.replace(/^(?:un|una|otro|otra)\s+/,"");
    const nextRefs=refs(next);
    const matched=items.filter(item=>item&&typeof item==="object"&&typeof item.treatment==="string"&&otherNames.includes(plain(item.treatment).trim())&&phrase.startsWith(plain(item.treatment).trim()));
    const compatible=matched.length>0&&matched.every(item=>{
      const system=rowNumberings[items.indexOf(item)];
      if(!system)return false;
      const declared=refs(next,system),where=typeof item.where==="string"?item.where:"";
      const parsed=whereFromSpeech(where,system);
      return quantityMatches(item,next)&&!ambiguousNumber(next)&&(!declared.length?!where.trim():!!where&&!range(where)&&!ambiguousNumber(where)&&!ambiguousZone(where)&&!parsed.problems.length&&parsed.teeth.length>0&&parsed.teeth.every(t=>declared.includes(String(t))));
    });
    if(!compatible)inconsistentSeparate=true;
    return compatible?";":separator;
  }):said;
  if(inconsistentSeparate)return true;
  // Si las filas señalan piezas distintas, una cláusula con la pieza de otra
  // prestación no aporta sus calificadores a la corona, aunque el nombre de la
  // fila sea un sinónimo o lleve más detalle que lo dictado.
  const otherItems=items.filter(item=>item&&typeof item==="object"&&typeof item.treatment==="string"&&!crown.test(plain(item.treatment)));
  const crownTeeth=items.flatMap((item,index)=>item&&typeof item==="object"&&typeof item.treatment==="string"&&crown.test(plain(item.treatment))&&typeof item.where==="string"&&rowNumberings[index]?refs(plain(item.where),rowNumberings[index]):[]);
  separated=separated.replace(/(?:,\s*|\b(?:y|tambien|ademas)\s+)/g,(separator,offset)=>{
    const before=separated.slice(0,offset).split(/[;,]/).at(-1)??"";
    const after=separated.slice(offset+separator.length).split(nextProcedure)[0]??"";
    const beforeRefs=refs(before), afterRefs=refs(after);
    const afterWords=words(after);
    const matchingItems=otherItems.filter(item=>{
      const identity=words(item.treatment).slice(0,2);
      return identity.length===2&&identifiesProcedure(item.treatment)&&identity.every(w=>afterWords.includes(w));
    });
    const matchingOther=matchingItems.length>0&&matchingItems.every(item=>{
      const system=rowNumberings[items.indexOf(item)];
      if(!system)return false;
      const itemRefs=typeof item.where==="string"?refs(plain(item.where),system):[];
      const declared=refs(after,system);
      const parsed=typeof item.where==="string"?whereFromSpeech(item.where,system):null;
      return quantityMatches(item,after)&&!ambiguousNumber(after)&&typeof item.where==="string"&&!range(item.where)&&!ambiguousNumber(item.where)&&!ambiguousZone(item.where)&&!!parsed&&!parsed.problems.length&&itemRefs.length>0&&itemRefs.every(t=>declared.includes(t));
    });
    const hasAfterRefs=matchingItems.some(item=>{const system=rowNumberings[items.indexOf(item)];return !!system&&refs(after,system).length>0;});
    if(crown.test(before)&&beforeRefs.some(t=>crownTeeth.includes(t))&&hasAfterRefs&&matchingItems.length&&!matchingOther)inconsistentSeparate=true;
    return crown.test(before)&&beforeRefs.some(t=>crownTeeth.includes(t))&&matchingOther?";":separator;
  });
  if(inconsistentSeparate)return true;
  const allClauses=separated.split(/;|,\s*(?=(?:(?:una?|otro|otra)\s+)?(?:coronas?|pfu|protesis|implante|exodoncia|control|resina|carilla|endodoncia|incrustacion))|\b(?:y|tambien|ademas)\s+(?=(?:(?:una?|otro|otra)\s+)?(?:coronas?|pfu|protesis|implante|exodoncia|control|resina|carilla|endodoncia|incrustacion))/);
  const clauses=allClauses.filter(s=>crown.test(s));
  const singleOnly=crownCount===1&&allClauses.length===1&&/\b(?:solo|solamente|unicamente|una sola)\s+(?:una?\s+)?(?:coronas?|pfu|protesis)\b/.test(said);
  return items.some(item=>{
    if(!item||typeof item!=="object"||typeof item.treatment!=="string"||item.index!==undefined)return false;
    const treatment=plain(item.treatment);
    if(!crown.test(treatment))return singleOnly;
    const system=rowNumberings[items.indexOf(item)];
    const teeth=typeof item.where==="string"&&system?refs(plain(item.where),system):[];
    const linked=teeth.length&&system?clauses.filter(clause=>teeth.some(t=>refs(clause,system).includes(t))):[];
    // Cuando cada corona distinta tiene su pieza explícita, la variante no se presta de una pieza a la otra.
    if(clauses.length>1&&clauses.every(c=>refs(c).length>0)&&teeth.length&&linked.length!==1)return true;
    const proposed=qualifiers.filter(v=>assertedCrownTerm(treatment,v));
    const candidates=linked.length===1?linked:clauses;
    // No combinar los calificadores de dos prestaciones diferentes, ni quitar los de la propia corona.
    return !candidates.some(clause=>{
      const asserted=qualifiers.filter(v=>assertedCrownTerm(clause,v));
      return proposed.every(v=>asserted.includes(v))&&asserted.every(v=>proposed.includes(v));
    });
  });
}
