import { isZip, nizaPlainText, nizaZipEntries, readNizaZipEntry } from "./niza-archive.ts";
import { NIZA_DOCUMENT_MAX_BYTES } from "./niza-document-text.ts";
import { buildImport, detectKind, needsNumbering, parseCsv, toRecords, type CsvKind, type Numbering, type Row } from "./platform-import.ts";

/** Lee la exportación CSV de la otra plataforma con el mismo conversor de Configuración. */
export async function prepareNizaPlatformImport(file:File,numbering: Numbering|null) {
  if(!file.size || file.size>NIZA_DOCUMENT_MAX_BYTES)throw new Error("El archivo debe pesar hasta 12 MB.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  const sources:Array<{name:string;bytes:Uint8Array}>=[], skipped:string[]=[];
  if(/\.zip$/i.test(file.name) && isZip(bytes)) {
    const entries=nizaZipEntries(bytes);
    const csv=entries.filter(e=>/\.csv$/i.test(e.name));
    if(csv.reduce((n,e)=>n+e.size,0)>24*1024*1024)throw new Error("Los CSV del ZIP superan 24 MB descomprimidos.");
    for(const entry of csv){const item=await readNizaZipEntry(bytes,entry.index);sources.push(item);}
    for(const entry of entries)if(!/\.csv$/i.test(entry.name))skipped.push(entry.name);
  } else if(/\.csv$/i.test(file.name))sources.push({name:file.name,bytes});
  else throw new Error("Adjunta un CSV o ZIP válido de la otra plataforma.");
  const tables:Partial<Record<CsvKind,Row[]>>={};
  let count=0;
  for(const source of sources) {
    const text=nizaPlainText(source.bytes,source.name);
    if(!text){skipped.push(source.name);continue;}
    const rows=parseCsv(text),kind=rows[0]?detectKind(rows[0]):null;
    if(!kind){skipped.push(source.name);continue;}
    count+=Math.max(0,rows.length-1);
    if(count>15000)throw new Error("El lote supera 15.000 filas. Usa Importar desde otra plataforma en Configuración.");
    tables[kind]=[...(tables[kind]??[]),...toRecords(rows)];
  }
  if(!Object.keys(tables).length)throw new Error("No reconocí CSV de pacientes, planes, evoluciones, pagos o aranceles.");
  if(needsNumbering(tables) && !numbering)return {needsNumbering:true as const,skipped};
  return {needsNumbering:false as const,skipped,result:buildImport(tables,numbering)};
}
