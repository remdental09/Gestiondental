/** La página de registros pertenece al motor; el fragmento de transporte es otra dimensión. */
export const RESPONSE_CHARS=6000;
export const validResponseOffset=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
export function splitLiveReadArgs(args:Record<string,unknown>) {
  const {responseOffset=0,responseVersion,...clinicalArgs}=args;
  return {responseOffset,responseVersion,clinicalArgs};
}
async function fingerprint(value:string):Promise<string>{
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,"0")).join("");
}
export async function pageLiveRead(name:string,value:unknown,responseOffset:number,responseVersion:unknown):Promise<unknown>{
  const serialized=JSON.stringify(value);
  // Una evolución individual debe ser íntegra: también la usa el control de edición con expectedBody.
  if(name==="get_evolution"||serialized.length<=RESPONSE_CHARS) {
    if(responseOffset!==0)return {readChanged:true,message:"La respuesta cambió. Reinicia la lectura desde la página de registros original."};
    return value;
  }
  const version=await fingerprint(serialized);
  if(responseOffset>0&&(responseVersion!==version||responseOffset>=serialized.length))return {readChanged:true,message:"La respuesta cambió o terminó. Reinicia la lectura de esta página; no mezcles fragmentos."};
  // Evitar partir un par sustituto UTF-16 (p. ej. emoji).
  let end=Math.min(serialized.length,responseOffset+RESPONSE_CHARS);
  if(end<serialized.length&&/[\uD800-\uDBFF]/.test(serialized[end-1]))end--;
  const more=end<serialized.length;
  const native=value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).filter(([key])=>["nextOffset","nextCursor","nextAfterId"].includes(key))):{};
  return {fragment:serialized.slice(responseOffset,end),responseVersion:version,responseOffset,nextResponseOffset:more?end:null,...(!more?native:{}),message:more?"Fragmento de la misma página: conserva argumentos y offset de registros; usa nextResponseOffset como responseOffset y responseVersion. No interpretes como página completa.":"Último fragmento de esta página. Une los fragmentos antes de interpretar; si hay cursor de registros, úsalo en una nueva llamada sin responseOffset ni responseVersion."};
}
