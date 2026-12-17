import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createPrintService,physicalPrinter} from "../desktop/print/service.mjs";
const key="a".repeat(64);
const printer="Epson clínica";
const origin="https://speakdent.cl";
const pdf=Buffer.from("%PDF-1.7\nfixture");
test("servicio local: origen, clave, impresora exacta, límites, PDF y trabajo de un solo uso",async()=>{
 let printed=0;
 const {server}=createPrintService({token:key,allowedPrinters:[printer],printers:async()=>[{name:printer,default:true},{name:"Microsoft Print to PDF"},{name:"HP local"}],submit:async(bytes,name,copies)=>{printed++;assert.deepEqual(bytes,pdf);assert.equal(name,printer);assert.equal(copies,2);}});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const base="http://127.0.0.1:"+server.address().port;
 const headers={Host:"127.0.0.1:18763",Origin:origin,Authorization:"Bearer "+key};
 const req=async(path,extra={})=>fetch(base+path,{...extra,headers:{...headers,...extra.headers}});
 try{
  assert.equal((await req("/printers",{headers:{Origin:"https://evil.invalid"}})).status,403);
  assert.equal((await req("/printers",{headers:{Authorization:"Bearer "+"b".repeat(64)}})).status,401);
  assert.equal((await req("/printers",{headers:{Authorization:"Bearer "+"é".repeat(64)}})).status,401);
  const list=await (await req("/printers")).json();assert.deepEqual(list.printers,[{name:printer,default:true}]);
  const id=randomUUID(),job={"Content-Type":"application/pdf","X-Print-Job":id,"X-Printer":encodeURIComponent(printer),"X-Copies":"2"};
  const post=(headers,body=pdf)=>req("/print",{method:"POST",headers,body});
  assert.equal((await post({...job,"X-Printer":encodeURIComponent("desconocida")})).status,409);
  assert.equal((await post({...job,"X-Printer":encodeURIComponent("HP local")})).status,409);
  assert.equal((await post({...job,"X-Copies":"6"})).status,400);
  assert.equal((await post(job,Buffer.from("not PDF"))).status,400);
  assert.equal(printed,0);
  const result=await (await post(job)).json();assert.equal(result.state,"submitted");assert.equal(printed,1);
  assert.equal((await (await post(job)).json()).state,"submitted");assert.equal(printed,1);
  assert.equal((await (await req("/jobs/"+id)).json()).state,"submitted");
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test("no permite impresoras virtuales conocidas ni argumentos de ejecución",()=>{
 for(const name of ["Microsoft Print to PDF","Microsoft XPS Document Writer","Fax","-print-to-default","abc\nx"])assert.equal(physicalPrinter(name),false);
 assert.equal(physicalPrinter(printer),true);
});

test("sin autorización local el servicio no inicia",()=>{assert.throws(()=>createPrintService({printers:async()=>[],submit:async()=>{},allowedPrinters:[]}));assert.throws(()=>createPrintService({printers:async()=>[],submit:async()=>{},allowedPrinters:["Microsoft Print to PDF"]}));});
