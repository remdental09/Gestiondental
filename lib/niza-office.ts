import { isZip, nizaZipEntries, readNizaZipEntry } from "./niza-archive.ts";
import { documentContentType } from "./niza-document-text.ts";

export const nizaOfficeName=(name:string)=>/\.(xlsx|xls|pptx)$/i.test(name);
/** Office y los documentos de texto modernos también usan contenedores ZIP. */
export const isNizaArchive=(bytes:Uint8Array,name:string)=>isZip(bytes) && !documentContentType(bytes,name) && !nizaOfficeName(name);
const MAX_UNPACKED=32*1024*1024;
const MAX_SLIDES=150,MAX_SHEETS=20,MAX_ROWS=2000,MAX_COLS=80;
const xmlText=(xml:string)=>Array.from(xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<\/a:p>/g),match=>{
  const text=match[1];
  if(text===undefined)return "\n";
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(all,entity:string)=>{
    const known:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
    if(entity[0]!=="#")return known[entity.toLowerCase()]??all;
    const n=entity[1]?.toLowerCase()==="x"?parseInt(entity.slice(2),16):Number(entity.slice(1));
    return Number.isInteger(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):all;
  });
}).join("");

/** Lee atributos XML sin ejecutar contenido ni resolver entidades externas. */
function xmlAttributes(tag:string):Map<string,string> {
  const attrs=new Map<string,string>();
  for(const match of tag.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const value=(match[2]??match[3]).replace(/&(amp|quot|apos|lt|gt);/g,(_,key:string)=>
      ({amp:"&",quot:'"',apos:"'",lt:"<",gt:">"} as Record<string,string>)[key]);
    if(attrs.has(match[1]))throw new Error("Atributos XML repetidos.");
    attrs.set(match[1],value);
  }
  return attrs;
}

/** El orden visible lo define sldIdLst y sus relaciones, aunque los archivos estén renumerados. */
async function orderedSlides(bytes:Uint8Array,entries:ReturnType<typeof nizaZipEntries>) {
  const presentation=entries.find(e=>e.name==="ppt/presentation.xml");
  const relationships=entries.find(e=>e.name==="ppt/_rels/presentation.xml.rels");
  if(!presentation || !relationships)throw new Error("Presentación sin relaciones de diapositivas.");
  const decode=async(index:number)=>new TextDecoder().decode((await readNizaZipEntry(bytes,index)).bytes);
  const [main,rels]=await Promise.all([decode(presentation.index),decode(relationships.index)]);
  const list=main.match(/<(?:[\w.-]+:)?sldIdLst\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?sldIdLst\s*>/)?.[1];
  if(!list)throw new Error("La presentación no define el orden de las diapositivas.");
  const targets=new Map<string,string>();
  for(const match of rels.matchAll(/<(?:[\w.-]+:)?Relationship(?=[\s/>])[^>]*>/g)) {
    const attrs=xmlAttributes(match[0]),id=attrs.get("Id"),type=attrs.get("Type"),target=attrs.get("Target");
    if(!id || !type?.endsWith("/slide"))continue;
    if(targets.has(id) || !target || attrs.get("TargetMode")==="External" ||
       /[\\%?#]/.test(target) || /^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/.test(target))
      throw new Error("Relación de diapositiva no válida.");
    const url=new URL(target,"https://office.invalid/ppt/presentation.xml");
    if(url.origin!=="https://office.invalid" || !/^\/ppt\/slides\/[^/]+\.xml$/.test(url.pathname))
      throw new Error("Destino de diapositiva no válido.");
    targets.set(id,url.pathname.slice(1));
  }
  const slides:Array<(typeof entries)[number]>=[],seen=new Set<string>();
  for(const match of list.matchAll(/<(?:[\w.-]+:)?sldId(?=[\s/>])[^>]*>/g)) {
    const attrs=xmlAttributes(match[0]);
    const ids=[...attrs].filter(([key])=>key.endsWith(":id")).map(([,value])=>value);
    const path=ids.length===1?targets.get(ids[0]):undefined;
    const entry=path?entries.find(e=>e.name===path):undefined;
    if(!entry || seen.has(entry.name))throw new Error("La diapositiva no tiene una relación válida.");
    seen.add(entry.name);slides.push(entry);
  }
  if(!slides.length)throw new Error("No hay diapositivas legibles.");
  return slides;
}

/** Lee contenido visible de hojas o diapositivas. Las fórmulas se tratan como texto y no se ejecutan. */
export async function extractNizaOffice(bytes:Uint8Array,name:string):Promise<{text:string;pages:number;truncated:boolean}|null> {
  if(!nizaOfficeName(name))return null;
  const ext=name.toLowerCase().split(".").pop();
  const entries=isZip(bytes)?nizaZipEntries(bytes):[];
  if(ext==="pptx") {
    if(!entries.some(e=>e.name==="ppt/presentation.xml"))throw new Error("Presentación no válida.");
    const slides=await orderedSlides(bytes,entries);
    let text="";
    for(const slide of slides.slice(0,MAX_SLIDES)) {
      const item=await readNizaZipEntry(bytes,slide.index);
      text+="\n"+slide.name+"\n"+xmlText(new TextDecoder().decode(item.bytes));
      if(text.length>200000)break;
    }
    return {text:text.trim(),pages:slides.length,truncated:slides.length>MAX_SLIDES || text.length>200000};
  }
  if(ext==="xlsx") {
    if(!entries.some(e=>e.name==="xl/workbook.xml") || entries.reduce((n,e)=>n+e.size,0)>MAX_UNPACKED)throw new Error("Hoja de cálculo no válida o demasiado grande.");
    // El lector de hojas recibe solo un ZIP cuyas entradas ya se descomprimieron con límites.
    for(const entry of entries)await readNizaZipEntry(bytes,entry.index);
  } else if(!(bytes[0]===0xd0 && bytes[1]===0xcf && bytes[2]===0x11 && bytes[3]===0xe0))throw new Error("Hoja XLS no válida.");
  const XLSX=await import("xlsx");
  const book=XLSX.read(bytes,{type:"array",sheetRows:MAX_ROWS+1,cellFormula:true,cellHTML:false,bookVBA:false});
  let text="",truncated=book.SheetNames.length>MAX_SHEETS;
  for(const sheetName of book.SheetNames.slice(0,MAX_SHEETS)) {
    const sheet=book.Sheets[sheetName],ref=sheet["!fullref"]??sheet["!ref"];
    text+="\n"+sheetName+"\n";
    if(!ref)continue;
    const range=XLSX.utils.decode_range(ref);
    if(range.e.r>=MAX_ROWS||range.e.c>=MAX_COLS)truncated=true;
    for(let row=range.s.r;row<=Math.min(range.e.r,MAX_ROWS-1);row++) {
      const cells:string[]=[];
      for(let col=0;col<=Math.min(range.e.c,MAX_COLS-1);col++) {
        const cell=sheet[XLSX.utils.encode_cell({r:row,c:col})];
        cells.push(cell ? (cell.w??(cell.v!==undefined?String(cell.v):cell.f?"="+cell.f:"")) : "");
      }
      if(cells.some(Boolean))text+=cells.join(" | ")+"\n";
      if(text.length>200000){truncated=true;break;}
    }
    if(text.length>200000)break;
  }
  return {text:text.trim(),pages:book.SheetNames.length,truncated};
}
