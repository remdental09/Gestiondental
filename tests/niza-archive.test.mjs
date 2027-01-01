import test from "node:test";
import assert from "node:assert/strict";
import { zip } from "./helpers/niza-zip-fixture.mjs";
import { isZip, nizaBytesVersion, nizaPlainText, nizaZipEntries, readNizaZipEntry } from "../lib/niza-archive.ts";
import { runNizaFileTool } from "../lib/niza-file-tools.ts";

test("enumera y lee una entrada ZIP comprimida o almacenada sin extraer rutas",async()=>{
  const bytes=zip([["informes/a.csv","nombre;valor",true],["b.json",'{"dato":"prueba"}',false]]);
  assert.equal(isZip(bytes),true);
  assert.deepEqual(nizaZipEntries(bytes).map(({index,name,size})=>({index,name,size})),[
    {index:0,name:"informes/a.csv",size:12},{index:1,name:"b.json",size:17}
  ]);
  assert.equal(new TextDecoder().decode((await readNizaZipEntry(bytes,0)).bytes),"nombre;valor");
  assert.equal((await readNizaZipEntry(bytes,1)).name,"b.json");
  assert.notEqual(await nizaBytesVersion(bytes),await nizaBytesVersion(zip([["b.json","otro",false]])));
  await assert.rejects(readNizaZipEntry(bytes,7));
});
test("rechaza rutas inseguras, datos corruptos y tamaños falsos",async()=>{
  assert.throws(()=>nizaZipEntries(zip([["../fuga.txt","texto",false]])));
  assert.throws(()=>nizaZipEntries(zip([["C:\\fuga.txt","texto",false]])));
  const corrupt=zip([["a.txt","texto",false]]);corrupt[35]^=1;
  await assert.rejects(readNizaZipEntry(corrupt,0));
  const bomb=zip([["a.txt","a".repeat(10000),true]]);
  const central=bomb.indexOf(Buffer.from([0x50,0x4b,0x01,0x02]));bomb.writeUInt32LE(1,central+24);
  await assert.rejects(readNizaZipEntry(bomb,0));
});
test("archivos de texto estructurado se leen como datos y los binarios se rechazan",()=>{
  const enc=new TextEncoder();
  for(const ext of ["csv","tsv","json","xml","md","yaml","yml"])assert.equal(nizaPlainText(enc.encode("dato de prueba"),"a."+ext),"dato de prueba");
  assert.equal(nizaPlainText(Uint8Array.from([0xff,0xfe,0x61,0]),"a.csv"),"a");
  assert.equal(nizaPlainText(Uint8Array.from([1,0,2]),"a.json"),null);
  assert.equal(nizaPlainText(enc.encode("texto"),"a.dcm"),null);
});
test("Niza conserva identidad de la entrada y versión del ZIP al solicitar lectura",async()=>{
  const file=new File(["zip ficticio"],"lote.zip");let body;
  const ctx={file,conversation:{},approved:false,current:()=>true,request:async(_url,options)=>{
    body=options.body;return Response.json({ok:true,text:"dato"});
  }};
  const result=await runNizaFileTool("read_clinical_file",{source:"attachment",entryIndex:2,archiveVersion:"version-zip",offset:6000,version:"version-texto"},ctx);
  assert.equal(result.text,"dato");
  assert.equal(body.get("entryIndex"),"2");assert.equal(body.get("archiveVersion"),"version-zip");
  assert.equal(body.get("offset"),"6000");assert.equal(body.get("version"),"version-texto");
});
