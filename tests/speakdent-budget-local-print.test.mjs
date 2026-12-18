import test from "node:test";
import assert from "node:assert/strict";
import {printBudgetLocally} from "../lib/live-local-print.ts";
const key="a".repeat(64),pdf=new Blob(["%PDF-1.7\nfixture"],{type:"application/pdf"});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
function fixture({uncertain=false}={}){
 let submissions=0;
 const request=async(url,init)=>{
  if(url.endsWith("/printers"))return json({ok:true,printers:[{name:"Epson",default:true}]});
  if(url.endsWith("/print")){submissions++;assert.equal(init.headers["X-Printer"],"Epson");if(uncertain)throw Error("network");return json({ok:true,state:"submitted"});}
  throw Error("unexpected");
 };
 return {request,count:()=>submissions};
}
test("presupuesto usa impresora predeterminada y no duplica",async()=>{
 const f=fixture(),deps={key,request:f.request,active:()=>true,conversation:{}};
 assert.equal((await printBudgetLocally(pdf,"preview",deps)).printRequested,true);
 assert.equal((await printBudgetLocally(pdf,"preview",deps)).ok,false);
 assert.equal(f.count(),1);
});
test("no imprime vista cambiada o PDF inválido",async()=>{
 const f=fixture(),deps={key,request:f.request,active:()=>false,conversation:{}};
 assert.equal((await printBudgetLocally(pdf,"preview",deps)).ok,false);
 assert.equal((await printBudgetLocally(new Blob(["bad"]),"preview",{...deps,active:()=>true})).ok,false);
 assert.equal(f.count(),0);
});
test("una respuesta incierta impide repetir o usar el navegador como respaldo",async()=>{
 const f=fixture({uncertain:true}),deps={key,request:f.request,active:()=>true,conversation:{}};
 const result=await printBudgetLocally(pdf,"preview",deps);
 assert.equal(result.uncertain,true);assert.notEqual(result.unavailable,true);
 assert.equal((await printBudgetLocally(pdf,"preview",deps)).ok,false);assert.equal(f.count(),1);
});
test("sin puente emparejado permite impresión del navegador",async()=>{
 const f=fixture();
 assert.equal((await printBudgetLocally(pdf,"preview",{key:"",request:f.request,active:()=>true,conversation:{}})).unavailable,true);
 assert.equal(f.count(),0);
});
