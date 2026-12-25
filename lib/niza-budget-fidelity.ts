const plain=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ,;.!?]+/g," ");
const crown=/\b(?:coronas?|pfu|protesis fijas? unitarias?)\b/;
export const crownVariants=[/\bsustitu\w*/,/\bimplantes?\b/,/\b(?:provisori|provisional)\w*/,/\bmaryland\b/,/\bretiro\b/,/\bremocion\b/,/\breparacion\b/,/\brecementacion\b/,/\bcontrol\b/,/\bprueba\b/];
export const crownMaterials=[/\b(?:zirconi|circoni)\w*\b/,/\bdisilicato\b/,/\bmetal\s+(?:ceramic\w*|porcelana)\b/,/\bceromero\b/,/\bresina hibrid\w*\b/,/\bacero\b/,/\b(?:libre de metal|sin metal)\b/,/(?<!metal\s)\bporcelana\b/];
const natural=/\b(?:dientes? natural(?:es)?|soporte dentario|dentosoportad\w*)\b/;
export const isCrownTreatment=(s:string)=>crown.test(plain(s));

/** Una mención negada o descartada no es evidencia de que el profesional pidió la variante. */
export function assertedCrownTerm(text:string, term:RegExp):boolean {
  const s=plain(text);
  for(const m of s.matchAll(new RegExp(term.source,"g"))){
    const before=s.slice(0,m.index).split(/[,;.!?]/).at(-1)??"";
    if(!/\b(?:no|sin|ni|nunca|tampoco)\s+(?:\w+\s+){0,5}$/.test(before))return true;
  }
  return false;
}

/** No interpretamos una transcripción parcial como autorización; solo detectamos un dato agregado por el modelo.
 * Un turno que solo pone valor o elige una opción anterior (sin nombrar la corona) conserva su ruta normal.
 */
export function crownVariantMismatch(text:string, items:unknown):boolean {
  const said=plain(text);
  if(!Array.isArray(items)||!crown.test(said))return false;
  const crownCount=[...said.matchAll(new RegExp(crown.source,"g"))].length;
  const qualifiers=[...crownVariants,...crownMaterials,natural];
  const refs=(s:string)=>[...s.matchAll(/\b(?:([1-8]\.[1-8])|pieza\s+(\d{1,2}))\b/g)].map(m=>m[1]??m[2]);
  const clauses=said.split(/;|,\s*(?=(?:una?\s+)?(?:coronas?|pfu|protesis))|\by\s+(?=(?:una?\s+)?(?:coronas?|pfu|protesis))/).filter(s=>crown.test(s));
  const singleOnly=crownCount===1&&/\b(?:solo|solamente|unicamente|una sola)\s+(?:una?\s+)?(?:coronas?|pfu|protesis)\b/.test(said);
  return items.some(item=>{
    if(!item||typeof item!=="object"||typeof item.treatment!=="string"||item.index!==undefined)return false;
    const treatment=plain(item.treatment);
    if(!crown.test(treatment))return singleOnly;
    const teeth=typeof item.where==="string"?refs(plain(item.where)):[];
    const linked=teeth.length?clauses.filter(clause=>teeth.some(t=>refs(clause).includes(t))):[];
    // Cuando cada corona distinta tiene su pieza explícita, la variante no se presta de una pieza a la otra.
    if(clauses.length>1&&clauses.every(c=>refs(c).length>0)&&teeth.length&&linked.length!==1)return true;
    const evidence=linked.length===1?linked[0]:said;
    const asserted=qualifiers.filter(v=>assertedCrownTerm(evidence,v));
    const proposed=qualifiers.filter(v=>assertedCrownTerm(treatment,v));
    // Contraindicaciones expresas y elementos no dictados no se deducen de la similitud.
    if(proposed.some(v=>!asserted.includes(v)))return true;
    // Con varias coronas nombradas no podemos distribuir calificadores entre piezas por intuición.
    // En una sola indicación no se puede eliminar soporte, material o tipo que sí se dijo.
    return (crownCount===1||linked.length===1)&&asserted.some(v=>!proposed.includes(v));
  });
}
