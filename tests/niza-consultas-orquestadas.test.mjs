import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pageLiveRead,splitLiveReadArgs} from "../lib/live-read-pagination.ts";
import {verifyVoiceImage} from "../lib/live-image-verification.ts";
test("offset de registros no se consume como fragmento",()=>{
 assert.deepEqual(splitLiveReadArgs({patientId:7,offset:20,responseOffset:6000,responseVersion:"v"}),{responseOffset:6000,responseVersion:"v",clinicalArgs:{patientId:7,offset:20}});
});
test("fragmentos de la misma página se recomponen sin perder cursor nativo",async()=>{
 const data={payments:[{concept:"á😀".repeat(5000)}],nextOffset:40};let offset=0,version,body="",page;
 do{page=await pageLiveRead("list_patient_payments",data,offset,version);version=page.responseVersion;body+=page.fragment;offset=page.nextResponseOffset;if(offset!==null)assert.equal(page.nextOffset,undefined);}while(offset!==null);
 assert.deepEqual(JSON.parse(body),data);assert.equal(page.nextOffset,40);
 const changed=await pageLiveRead("list_patient_payments",{...data,nextOffset:41},6000,version);assert.equal(changed.readChanged,true);
 const full={found:true,evolution:{body:"a".repeat(12000)}};assert.equal(await pageLiveRead("get_evolution",full,0,undefined),full);
});
test("visor exacto, carga real de imagen y PDF sin afirmar lectura",async()=>{
 const root=(id,image)=>({querySelectorAll:()=>[{getAttribute:()=>String(id),querySelector:()=>image}]});
 const wait=async()=>{};
 assert.equal((await verifyVoiceImage("patient",7,root(8,null),wait)).shown,false);
 assert.equal((await verifyVoiceImage("patient",7,root(7,{complete:true,naturalWidth:300}),wait)).contentLoaded,true);
 assert.equal((await verifyVoiceImage("patient",7,root(7,{complete:true,naturalWidth:0}),wait)).shown,false);
 assert.equal((await verifyVoiceImage("received",7,root(7,null),wait)).contentLoaded,null);
});
test("la ruta conserva argumentos nativos y la bandeja no trunca la búsqueda",()=>{
 const route=readFileSync(new URL("../app/api/live/action/route.ts",import.meta.url),"utf8");
 const mcp=readFileSync(new URL("../app/mcp/route.ts",import.meta.url),"utf8");
 assert.match(route,/arguments:args/);assert.match(route,/pageLiveRead\(data.name,value,responseOffset,responseVersion\)/);
 assert.match(mcp,/ORDER BY received_at DESC, id DESC LIMIT/);
 assert.match(mcp,/scannedCount: rows.results.length/);
 assert.doesNotMatch(mcp,/return string\(value, 180\)\.normalize/);
});
