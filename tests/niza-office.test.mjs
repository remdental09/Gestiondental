import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { zip } from "./helpers/niza-zip-fixture.mjs";
import { extractNizaOffice } from "../lib/niza-office.ts";
import { prepareNizaPlatformImport } from "../lib/niza-platform-import.ts";

test("lee hojas XLSX y XLS sin ejecutar fórmulas",async()=>{
  const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([["Informe","Valor"],["Prueba",42]]);
  sheet.C3={t:"n",f:"1+1",v:2};
  sheet["!ref"]="A1:C3";XLSX.utils.book_append_sheet(book,sheet,"Resultados");
  for(const [ext,bookType] of [["xlsx","xlsx"],["xls","biff8"]]) {
    const bytes=new Uint8Array(XLSX.write(book,{type:"array",bookType}));
    const doc=await extractNizaOffice(bytes,"informe."+ext);
    assert.match(doc.text,/Resultados/);assert.match(doc.text,/Prueba/);assert.match(doc.text,/42/);
    assert.equal(doc.truncated,false);
  }
  await assert.rejects(extractNizaOffice(new Uint8Array([1,2,3]),"falso.xlsx"));
});
test("extrae texto de diapositivas en orden y decodifica entidades",async()=>{
  const bytes=zip([
    ["ppt/presentation.xml","<p:presentation/>",true],
    ["ppt/slides/slide10.xml","<a:p><a:t>Diez</a:t></a:p>",true],
    ["ppt/slides/slide2.xml","<a:p><a:t>Hallazgo &amp; revisión</a:t></a:p>",false]
  ]);
  const doc=await extractNizaOffice(bytes,"presentacion.pptx");
  assert.equal(doc.pages,2);assert.match(doc.text,/Hallazgo & revisión/);
  assert.ok(doc.text.indexOf("Hallazgo")<doc.text.indexOf("Diez"));
  assert.doesNotMatch(doc.text,/<a:/);
});
test("una exportación ZIP de CSV usa el mismo conversor de importación",async()=>{
  const bytes=zip([["pacientes.csv","DNI;Nombre;Apellido\n12345678-5;Ana;Pérez",true],["nota.txt","se omite",false]]);
  const result=await prepareNizaPlatformImport(new File([bytes],"exportacion.zip"),null);
  assert.equal(result.result.totals.pacientes,1);assert.deepEqual(result.skipped,["nota.txt"]);
});

test("reconoce Office dentro de ZIP y conserva las columnas vacías",async()=>{
  const {isNizaArchive}=await import("../lib/niza-office.ts");
  const {nizaZipEntries,readNizaZipEntry}=await import("../lib/niza-archive.ts");
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([["Pieza","Hallazgo","Valor"],["3.6",null,10000]]);
  XLSX.utils.book_append_sheet(book,sheet,"Resultados");
  const workbook=new Uint8Array(XLSX.write(book,{type:"array",bookType:"xlsx"}));
  const slides=zip([["ppt/presentation.xml","<p:presentation/>",true],["ppt/slides/slide1.xml","<a:p><a:t>Texto</a:t></a:p>",true]]);
  const outer=zip([["informe.xlsx",workbook,true],["presentacion.pptx",slides,true],["otro.zip",zip([["x.csv","a,b",false]]),false]]);
  assert.equal(isNizaArchive(outer,"lote.zip"),true);
  for(const entry of nizaZipEntries(outer)) {
    const item=await readNizaZipEntry(outer,entry.index);
    assert.equal(isNizaArchive(item.bytes,item.name),item.name==="otro.zip");
    if(item.name.endsWith(".xlsx")) {
      const doc=await extractNizaOffice(item.bytes,item.name);
      assert.ok(doc.text.includes("3.6 |  | 10000"));
    }
    if(item.name.endsWith(".pptx"))assert.match((await extractNizaOffice(item.bytes,item.name)).text,/Texto/);
  }
});
