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

/** Lee contenido visible de hojas o diapositivas. Las fórmulas se tratan como texto y no se ejecutan. */
export async function extractNizaOffice(bytes:Uint8Array,name:string):Promise<{text:string;pages:number;truncated:boolean}|null> {
  if(!nizaOfficeName(name))return null;
  const ext=name.toLowerCase().split(".").pop();
  const entries=isZip(bytes)?nizaZipEntries(bytes):[];
  if(ext==="pptx") {
    if(!entries.some(e=>e.name==="ppt/presentation.xml"))throw new Error("Presentación no válida.");
    const slides=entries.filter(e=>/^ppt\/slides\/slide\d+\.xml$/.test(e.name))
      .sort((a,b)=>Number(a.name.match(/\d+/)?.[0])-Number(b.name.match(/\d+/)?.[0]));
    if(!slides.length)throw new Error("No hay diapositivas legibles.");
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
