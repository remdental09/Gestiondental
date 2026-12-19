/** Lectura de ZIP en memoria, sin escribir rutas ni extraer archivos ajenos al solicitado. */
import { NIZA_DOCUMENT_MAX_BYTES } from "./niza-document-text.ts";

type Entry = { index:number; name:string; size:number; compressed:number; method:number; offset:number; crc:number };
const MAX_ENTRIES=200;
const invalid=()=>new Error("El ZIP está dañado o usa una compresión no compatible.");

export function isZip(bytes:Uint8Array) {
  return bytes.length>=4 && bytes[0]===0x50 && bytes[1]===0x4b && bytes[2]===3 && bytes[3]===4;
}

export function nizaZipEntries(bytes:Uint8Array):Entry[] {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let end=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--) {
    if(v.getUint32(p,true)===0x06054b50 && p+22+v.getUint16(p+20,true)===bytes.length){end=p;break;}
  }
  if(end<0 || v.getUint16(end+4,true)!==0 || v.getUint16(end+6,true)!==0 ||
     v.getUint16(end+8,true)!==v.getUint16(end+10,true))throw invalid();
  const count=v.getUint16(end+10,true), start=v.getUint32(end+16,true), length=v.getUint32(end+12,true);
  if(count>MAX_ENTRIES || start+length!==end)throw new Error("El ZIP supera 200 entradas o tiene un índice no compatible.");
  const entries:Entry[]=[];
  let at=start;
  for(let i=0;i<count;i++) {
    if(at+46>end || v.getUint32(at,true)!==0x02014b50)throw invalid();
    const flags=v.getUint16(at+8,true),method=v.getUint16(at+10,true),crc=v.getUint32(at+16,true),compressed=v.getUint32(at+20,true),size=v.getUint32(at+24,true);
    const n=v.getUint16(at+28,true),extra=v.getUint16(at+30,true),comment=v.getUint16(at+32,true),local=v.getUint32(at+42,true);
    if(at+46+n+extra+comment>end || local+30>start || v.getUint32(local,true)!==0x04034b50)throw invalid();
    const name=new TextDecoder(flags&0x800?"utf-8":"windows-1252").decode(bytes.subarray(at+46,at+46+n));
    const offset=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
    if(offset+compressed>start || name.length>255 || /[\u0000-\u001f]/.test(name) ||
       name.startsWith("/") || name.includes("\\") || name.split("/").some(part=>part===".."))throw invalid();
    if(!name.endsWith("/"))entries.push({index:entries.length,name,size,compressed,method:(flags&1)?-1:method,offset,crc});
    at+=46+n+extra+comment;
  }
  if(at!==end)throw invalid();
  return entries;
}

function crc32(bytes:Uint8Array) {
  let crc=0xffffffff;
  for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}

export async function readNizaZipEntry(bytes:Uint8Array,index:number):Promise<{name:string;bytes:Uint8Array}> {
  const entry=nizaZipEntries(bytes)[index];
  if(!entry || !Number.isSafeInteger(index) || index<0)throw new Error("Entrada ZIP no encontrada.");
  if(entry.size>NIZA_DOCUMENT_MAX_BYTES || ![0,8].includes(entry.method))throw new Error("La entrada está cifrada, supera 12 MB o usa una compresión no compatible.");
  const raw=bytes.slice(entry.offset,entry.offset+entry.compressed);
  if(entry.method===0) {
    if(raw.length!==entry.size || crc32(raw)!==entry.crc)throw invalid();
    return {name:entry.name,bytes:raw};
  }
  const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts:Uint8Array[]=[];let total=0;
  for(;;) {
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>entry.size || total>NIZA_DOCUMENT_MAX_BYTES){await reader.cancel();throw invalid();}
    parts.push(value);
  }
  if(total!==entry.size)throw invalid();
  const out=new Uint8Array(total);let at=0;
  for(const part of parts){out.set(part,at);at+=part.length;}
  if(crc32(out)!==entry.crc)throw invalid();
  return {name:entry.name,bytes:out};
}

/** Archivos de datos y texto plano, leídos como datos sin ejecutar contenido. */
export function nizaPlainText(bytes:Uint8Array,name:string):string|null {
  if(!/\.(csv|tsv|json|xml|md|ya?ml)$/i.test(name) || !bytes.length) return null;
  let text:string;
  try {
    if(bytes[0]===0xff && bytes[1]===0xfe)text=new TextDecoder("utf-16le",{fatal:true}).decode(bytes);
    else if(bytes[0]===0xfe && bytes[1]===0xff)text=new TextDecoder("utf-16be",{fatal:true}).decode(bytes);
    else {
      if(bytes.includes(0))return null;
      try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
      catch{text=new TextDecoder("windows-1252").decode(bytes);}
    }
  }catch{return null;}
  return text.includes("\0") || !text.trim() ? null : text;
}

export async function nizaBytesVersion(bytes:Uint8Array) {
  const digest=await crypto.subtle.digest("SHA-256",bytes.slice().buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
