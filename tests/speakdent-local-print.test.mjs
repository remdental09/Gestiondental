import test from "node:test";
import assert from "node:assert/strict";
import {printLocalDocument} from "../lib/live-local-print.ts";
const key="a".repeat(64),args={patientId:7,documentId:9,printerName:"Epson",copies:1};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
function fixture({wrong=false,uncertain=false}={}){
 let submits=0;
 const request=async(url,init)=>{
 if(url.endsWith("/printers"))return json({ok:true,printers:[{name:"Epson",default:true}]});
 if(url.startsWith("/api/documentos?"))return json({documents:[{id:9,patientId:wrong?8:7,status:"emitido",verifyToken:"fixture"}]});
 if(url.startsWith("/api/documentos/pdf?"))return new Response("%PDF-1.7\nfixture",{headers:{"Content-Type":"application/pdf"}});
 if(url.endsWith("/print")){submits++;assert.equal(init.headers["X-Printer"],"Epson");assert.equal(init.credentials,"omit");if(uncertain)throw Error("network");return json({ok:true,state:"submitted"});}
 throw Error("unexpected");
 };
 return {request,submits:()=>submits};
}
test("solo imprime folio emitido del paciente exacto, una vez por conversación",async()=>{
 const f=fixture(),deps={key,request:f.request,active:()=>true,conversation:{}};
 assert.equal((await printLocalDocument(args,deps)).printRequested,true);
 assert.equal((await printLocalDocument(args,deps)).ok,false);
 assert.equal(f.submits(),1);
 const other=fixture({wrong:true});
 assert.equal((await printLocalDocument(args,{...deps,request:other.request,conversation:{}})).ok,false);assert.equal(other.submits(),0);
 const gone=fixture();assert.equal((await printLocalDocument(args,{...deps,request:gone.request,conversation:{},active:()=>false})).ok,false);assert.equal(gone.submits(),0);
});
test("resultado incierto impide reenviar automáticamente",async()=>{
 const f=fixture({uncertain:true}),deps={key,request:f.request,active:()=>true,conversation:{}};
 assert.equal((await printLocalDocument(args,deps)).uncertain,true);
 assert.equal((await printLocalDocument(args,deps)).ok,false);assert.equal(f.submits(),1);
});
