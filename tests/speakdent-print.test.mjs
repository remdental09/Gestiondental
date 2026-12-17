import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {request as httpRequest} from "node:http";
// Node fetch normalizes Host to the ephemeral test port; use raw HTTP so the real Host guard is tested.
function requestHttp(url,init={}){return new Promise((resolve,reject)=>{const req=httpRequest(url,{method:init.method??"GET",headers:init.headers},res=>{const chunks=[];res.on("data",chunk=>chunks.push(chunk));res.on("end",()=>resolve({status:res.statusCode,json:async()=>JSON.parse(Buffer.concat(chunks).toString())}));res.on("error",reject);});req.on("error",reject);req.end(init.body);});}
import {createPrintService} from "../desktop/print/service.mjs";
import {printLocalDocument} from "../lib/live-local-print.ts";
test("loopback print service checks origin, pairing, exact printer, PDF, and duplicate job ID",async()=>{
 const token="a".repeat(64),jobs=[];
 const {server}=createPrintService({token,allowedPrinters:["Fiction Epson"],printers:async()=>[{name:"Fiction Epson",default:true},{name:"Microsoft Print to PDF"}],submit:async(bytes,name,copies)=>jobs.push({name,copies,bytes:bytes.length})});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port;
 const auth={Host:"127.0.0.1:18763",Origin:"https://speakdent.cl",Authorization:"Bearer "+token};
 const send=(path,headers={},body)=>requestHttp(url+path,{method:body?"POST":"GET",headers:{...auth,...headers},body});
 try{
  assert.equal((await send("/printers",{Origin:"https://other.invalid"})).status,403);
  assert.equal((await send("/printers",{Authorization:"Bearer "+"b".repeat(64)})).status,401);
  const list=await (await send("/printers")).json();assert.deepEqual(list.printers,[{name:"Fiction Epson",default:true}]);
  const headers={"Content-Type":"application/pdf","X-Print-Job":randomUUID(),"X-Printer":encodeURIComponent("Fiction Epson"),"X-Copies":"2"};
  assert.equal((await send("/print",{...headers,"X-Printer":"wrong"},"%PDF-1.7")).status,409);
  assert.equal((await send("/print",headers,"not PDF")).status,400);
  const first=await (await send("/print",headers,"%PDF-1.7")).json();assert.equal(first.state,"submitted");
  const duplicate=await (await send("/print",headers,"%PDF-1.7")).json();assert.equal(duplicate.state,"submitted");
  assert.equal(jobs.length,1);assert.equal(jobs[0].copies,2);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test("voice only submits exact issued document and printer; refuses repeat within conversation",async()=>{
 const doc={id:9,patientId:7,status:"emitido",verifyToken:"fake"},calls=[];
 let current=true;
 const request=async(url,init)=>{calls.push([url,init?.method]);if(url.endsWith("/printers"))return Response.json({ok:true,printers:[{name:"Epson",default:true}]});if(url.startsWith("/api/documentos?"))return Response.json({documents:[doc]});if(url.startsWith("/api/documentos/pdf?"))return new Response("%PDF-1.7\nfixture",{headers:{"Content-Type":"application/pdf"}});if(url.endsWith("/print"))return Response.json({ok:true,state:"submitted"});throw Error("unexpected");};
 const deps={conversation:{},active:()=>current,request,key:"a".repeat(64)},args={patientId:7,documentId:9,printerName:"Epson",copies:1};
 assert.equal((await printLocalDocument({...args,patientId:8},deps)).ok,false);
 assert.equal((await printLocalDocument({...args,printerName:"wrong"},deps)).ok,false);
 current=false;assert.equal((await printLocalDocument(args,deps)).ok,false);current=true;
 assert.equal((await printLocalDocument(args,deps)).printRequested,true);
 assert.equal((await printLocalDocument(args,deps)).ok,false);
 assert.equal(calls.filter(([url,method])=>url.endsWith("/print")&&method==="POST").length,1);
});
