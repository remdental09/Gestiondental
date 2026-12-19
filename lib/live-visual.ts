/** Fase 5B: recupera bytes reales sin confundirlos con el resultado de una IA. */
export const MAX_VISUAL_BYTES = 8 * 1024 * 1024;
export function visualIds(value: unknown): {patientId:number;imageId:number}|null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const {patientId,imageId}=value as Record<string,unknown>;
  return typeof patientId==="number" && Number.isSafeInteger(patientId) && patientId>0 &&
    typeof imageId==="number" && Number.isSafeInteger(imageId) && imageId>0 ? {patientId,imageId}:null;
}
type RasterMime = "image/jpeg"|"image/png"|"image/webp";
export function recoverVisual(result: {structuredContent?:unknown;content?:unknown},ids:{patientId:number;imageId:number}) {
  const meta=result.structuredContent as Record<string,unknown>|undefined;
  if (!meta || meta.patientId!==ids.patientId || meta.imageId!==ids.imageId || !Array.isArray(result.content)) return null;
  const attachments=result.content.filter((item:unknown)=>item && typeof item==="object" && (item as Record<string,unknown>).type==="image");
  if (attachments.length!==1) return null;
  const {data,mimeType}=attachments[0] as Record<string,unknown>;
  if (typeof data!=="string" || typeof mimeType!=="string" || mimeType!==meta.contentType ||
      !["image/jpeg","image/png","image/webp"].includes(mimeType) || data.length<16 || data.length>Math.ceil(MAX_VISUAL_BYTES/3)*4 || data.length%4!==0) return null;
  let header:string;
  try { header=atob(data.slice(0,16)); } catch { return null; }
  const size=data.length/4*3-(data.endsWith("==")?2:data.endsWith("=")?1:0);
  if (size!==meta.size || size>MAX_VISUAL_BYTES) return null;
  const signature=mimeType==="image/jpeg"?header.startsWith("\xff\xd8\xff"):
    mimeType==="image/png"?header.startsWith("\x89PNG\r\n\x1a\n"):header.startsWith("RIFF")&&header.slice(8,12)==="WEBP";
  if (!signature) return null;
  return {data,mimeType:mimeType as RasterMime,size,kind:typeof meta.kind==="string"?meta.kind:""};
}
/** Solo fotografías identificadas como tales: nunca interpretar radiografías/CBCT ni archivos sin clasificar. */
export function permitsPhotoQuality(kind:string):boolean {
  const clean=kind.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();
  return ["fotografia","fotografia clinica","fotografia intraoral","fotografia extraoral","foto","foto clinica","foto ortodoncia"].includes(clean);
}
export const PHOTO_QUALITY_FIELDS = ["nitidez","iluminacion","encuadre"] as const;
const qualityValues = ["adecuada","limitada","incierta"] as const;
export function parsePhotoQuality(raw:unknown) {
  if (typeof raw!=="string") return null;
  try {
    const value=JSON.parse(raw) as Record<string,unknown>;
    if (!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).length!==3) return null;
    if (!PHOTO_QUALITY_FIELDS.every(key=>qualityValues.includes(value[key] as typeof qualityValues[number]))) return null;
    return {nitidez:value.nitidez,iluminacion:value.iluminacion,encuadre:value.encuadre};
  } catch { return null; }
}

/** Una captura 2D permite observaciones orientativas, nunca revisar un volumen CBCT. */
export function permitsRadiographicReview(kind:string):boolean {
  const normalized=kind.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();
  return ["radiografia","rx ortodoncia","rx endodoncia","captura cbct"].includes(normalized);
}
export function parseRadiographicDescription(raw:unknown):{observations:string[];limitations:string[]}|null {
  if(typeof raw!=="string")return null;
  try {
    const value=JSON.parse(raw) as Record<string,unknown>;
    const list=(v:unknown):string[]|null=>Array.isArray(v)&&v.length<=12&&v.every(x=>typeof x==="string"&&x.trim().length>0&&x.length<=600)?v.map(x=>String(x).trim()):null;
    const observations=list(value.observations),limitations=list(value.limitations);
    return observations&&limitations&&limitations.length?{observations,limitations}:null;
  }catch{return null;}
}
