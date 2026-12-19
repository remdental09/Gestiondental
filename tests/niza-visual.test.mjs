import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {visualIds,recoverVisual,permitsPhotoQuality,parsePhotoQuality} from "../lib/live-visual.ts";
const ids={patientId:7,imageId:13};
const bytes=Uint8Array.from([255,216,255,224,0,16,74,70,73,70,0,1,255,217]);
const data=Buffer.from(bytes).toString("base64");
const result={structuredContent:{...ids,contentType:"image/jpeg",size:bytes.length,kind:"Fotografía"},content:[{type:"text",text:"metadata"},{type:"image",data,mimeType:"image/jpeg"}]};
test("recuperación exige IDs numéricos y exactos",()=>{
 assert.deepEqual(visualIds(ids),ids);
 assert.equal(visualIds({patientId:"7",imageId:13}),null);
 assert.equal(visualIds({patientId:7,imageId:0}),null);
 assert.equal(recoverVisual(result,{...ids,patientId:8}),null);
 assert.equal(recoverVisual(result,{...ids,imageId:14}),null);
});
test("original raster requiere bytes, MIME, firma y tamaño coherentes",()=>{
 assert.equal(recoverVisual(result,ids)?.data,data);
 assert.equal(recoverVisual({...result,content:[result.content[0]]},ids),null);
 assert.equal(recoverVisual({...result,content:[...result.content,result.content[1]]},ids),null);
 assert.equal(recoverVisual({...result,structuredContent:{...result.structuredContent,size:100}},ids),null);
 assert.equal(recoverVisual({...result,content:[{type:"image",data:"AAAAAAAAAAAAAAAAAAAA",mimeType:"image/jpeg"}]},ids),null);
 assert.equal(recoverVisual({...result,structuredContent:{...result.structuredContent,contentType:"application/pdf"}},ids),null);
});
test("la revisión de calidad fotográfica excluye radiografías y CBCT",()=>{
 assert.equal(permitsPhotoQuality("Fotografía clínica"),true);
 for(const kind of ["Foto clínica","Foto ortodoncia"])assert.equal(permitsPhotoQuality(kind),true);
 for(const kind of ["Radiografía","Captura CBCT","Tomografía","Informe",""])assert.equal(permitsPhotoQuality(kind),false);
 const quality={nitidez:"adecuada",iluminacion:"limitada",encuadre:"incierta"};
 assert.deepEqual(parsePhotoQuality(JSON.stringify(quality)),quality);
 assert.equal(parsePhotoQuality(JSON.stringify({...quality,diagnostico:"caries"})),null);
 assert.equal(parsePhotoQuality(JSON.stringify({...quality,nitidez:"caries"})),null);
 assert.equal(parsePhotoQuality("error"),null);
});
test("la ruta conserva autenticación y no remite datos sin activación",()=>{
 const route=readFileSync(new URL("../app/api/live/visual/route.ts",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(route,/\"titular\",\"admin\",\"dentista\".*spaceRoleOf\(user\)/);
 assert.match(route,/clinicalRpc\(user.userId/);
 assert.match(route,/preview:false/);
 assert.match(route,/NIZA_VISUAL_ANALYSIS!=="1"/);
 assert.match(route,/store:false/);
 assert.match(route,/aiLimitResponse/);
 assert.match(panel,/sameImage.contentLoaded===true/);
 assert.match(panel,/screenRef.current\?\.patientId===patientId/);
});
