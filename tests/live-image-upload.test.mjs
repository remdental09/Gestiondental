import test from "node:test";
import assert from "node:assert/strict";
import {runPatientImageUpload} from "../lib/live-image-upload.ts";

const args={patientId:4,kind:"Radiografía",tooth:36,note:"Control"};
const file=new File(["%PDF-1.7 prueba"],"rx.pdf",{type:"application/pdf"});

test("la orden sube el archivo de inmediato, una sola vez, y lo verifica en la misma ficha",async()=>{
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
 const saved=await runPatientImageUpload(args,deps);
 assert.equal(saved.verified,true);assert.equal(writes,1);
 const repeated=await runPatientImageUpload(args,deps);
 assert.equal(repeated.ok,false);assert.equal(writes,1);
});

test("sin ficha vigente no sube nada, y un rechazo del servidor permite reintentar",async()=>{
 let writes=0;
 const other=new File(["%PDF-1.7 otro"],"otro.pdf",{type:"application/pdf"});
 const request=async()=>{writes++;return Response.json({error:"Tipo no permitido."},{status:400});};
 assert.equal((await runPatientImageUpload(args,{file:other,conversation:{},current:()=>false,request})).ok,false);
 assert.equal(writes,0);
 for(let i=1;i<=2;i++){
  const result=await runPatientImageUpload(args,{file:other,conversation:{},current:()=>true,request});
  assert.equal(result.ok,false);assert.equal(writes,i);
 }
});
