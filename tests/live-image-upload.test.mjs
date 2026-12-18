import test from "node:test";
import assert from "node:assert/strict";
import {runPatientImageUpload} from "../lib/live-image-upload.ts";

const args={patientId:4,kind:"Radiografía",tooth:36,note:"Control"};
const file=new File(["%PDF-1.7 prueba"],"rx.pdf",{type:"application/pdf"});

test("archivo se sube solo tras confirmar y se verifica en la misma ficha",async()=>{
 let writes=0;
 const request=async(path,options={})=>{
  if(path==="/api/images"){
   writes++;
   assert.equal(options.body.get("patientId"),"4");
   assert.equal(options.body.get("file").name,"rx.pdf");
   return Response.json({image:{id:7}});
  }
  return Response.json({clinicalImages:[{id:7,...args}]});
 };
 const deps={file,conversation:{},current:()=>true,request};
 const first=await runPatientImageUpload(args,deps);
 assert.equal(first.needsVoiceConfirmation,true);assert.equal(writes,0);
 const saved=await runPatientImageUpload({...args,confirmationId:first.confirmationId},deps);
 assert.equal(saved.verified,true);assert.equal(writes,1);
 const repeated=await runPatientImageUpload({...args,confirmationId:first.confirmationId},deps);
 assert.equal(repeated.ok,false);assert.equal(writes,1);
});

test("cambiar el archivo invalida la confirmación",async()=>{
 let writes=0;
 const deps={file,conversation:{},current:()=>true,request:async()=>{writes++;return Response.json({});}};
 const first=await runPatientImageUpload(args,deps);
 const other=new File(["%PDF-1.7 otro"],"otro.pdf",{type:"application/pdf"});
 const result=await runPatientImageUpload({...args,confirmationId:first.confirmationId},{...deps,file:other});
 assert.equal(result.ok,false);assert.equal(writes,0);
});
