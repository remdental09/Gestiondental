const plain=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]+/g," ");
const crown=/\b(?:coronas?|pfu|protesis fijas? unitarias?)\b/;
const variants=[/\bsustitu\w*/,/\bimplantes?\b/,/\b(?:provisori|provisional)\w*/,/\bmaryland\b/,/\bretiro\b/,/\bremocion\b/,/\breparacion\b/,/\brecementacion\b/,/\bcontrol\b/,/\bprueba\b/];

/** No interpretamos una transcripción parcial como autorización; solo detectamos un dato agregado por el modelo.
 * Un turno que solo pone valor o elige una opción anterior (sin nombrar la corona) conserva su ruta normal.
 */
export function crownVariantMismatch(text:string, items:unknown):boolean {
  const said=plain(text);
  if(!Array.isArray(items)||!crown.test(said))return false;
  return items.some(item=>{
    if(!item||typeof item!=="object"||typeof item.treatment!=="string"||item.index!==undefined)return false;
    const treatment=plain(item.treatment);
    return crown.test(treatment)&&variants.some(v=>v.test(treatment)&&!v.test(said));
  });
}
