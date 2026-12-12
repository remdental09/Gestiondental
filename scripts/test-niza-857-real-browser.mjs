import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
const {chromium}=process.env.BUDGET_PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.BUDGET_PLAYWRIGHT_MODULE).href):await import("playwright");
const base="http://127.0.0.1:8790",origin="http://127.0.0.1:5183";
const get=async path=>{const r=await fetch(base+path);assert.equal(r.status,200,"Isolated backend read failed");return r.json();};
const api=async(path,body)=>{const r=await fetch(base+path,{method:"POST",headers:{origin:base,"Content-Type":"application/json"},body:JSON.stringify(body)});return r;};
const health=await get("/health");assert.equal(health.isolated,true);
assert.equal((await api("/seed",{})).status,200);
if(!health.keyPresent){
 const blocked=await api("/api/live/session",{sdp:"v=0\r\n"});
 assert.equal(blocked.status,503);
 console.log("NIZA_REAL_NOT_RUN: falta secreto; arranque del Worker, D1 local y rechazo seguro verificados.");
 process.exit(0);
}
const tmp=mkdtempSync(join(tmpdir(),"niza-857-"));
const clips=[
 "Niza, busca al paciente Alfa Ficticio y abre sus presupuestos.",
 "Crea un borrador nuevo llamado Validación Niza. Agrega una prestación llamada Control ficticio por cincuenta mil pesos. No lo guardes todavía.",
 "Guarda el presupuesto que acabas de preparar.",
 "Sí, confirmo el guardado del presupuesto de Alfa."
].map((phrase,i)=>{const path=join(tmp,i+".wav");execFileSync("espeak-ng",["-v","es","-s","155","-w",path,phrase]);return readFileSync(path).toString("base64");});
const server=await createServer({configFile:false,plugins:[react()],css:{postcss:{plugins:[tailwindcss()]}},resolve:{alias:{"@":process.cwd()}},server:{host:"127.0.0.1",port:5183,strictPort:true}});
let browser,page,deadline;
try{
 await server.listen();browser=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});
 page=await browser.newPage({viewport:{width:1280,height:850}});
 page.setDefaultTimeout(20000);
 await page.addInitScript(()=>{
  // Only the microphone source is synthetic. Peer connection, session, model and panel are real.
  const audio={context:null,destination:null};
  navigator.mediaDevices.getUserMedia=async constraints=>{
   if(!constraints?.audio)throw Error("Only synthetic audio allowed");
   if(!audio.context){audio.context=new AudioContext();audio.destination=audio.context.createMediaStreamDestination();}
   await audio.context.resume();return audio.destination.stream;
  };
  window.playNizaFixture=async encoded=>{
   const c=audio.context;if(!c)throw Error("Mic not open");
   const bytes=Uint8Array.from(atob(encoded),s=>s.charCodeAt(0));
   const buffer=await c.decodeAudioData(bytes.buffer);
   const node=c.createBufferSource();node.buffer=buffer;node.connect(audio.destination);
   return new Promise(resolve=>{node.onended=resolve;node.start();});
  };
  window.nizaCalls=[];window.nizaEvents=[];
  const nativeCreate=RTCPeerConnection.prototype.createDataChannel;
  RTCPeerConnection.prototype.createDataChannel=function(...args){
   const ch=nativeCreate.apply(this,args),nativeSend=ch.send.bind(ch);
   ch.addEventListener("message",e=>{try{const m=JSON.parse(e.data);if(typeof m.type==="string")window.nizaEvents.push(m.type);const i=m.event?.item;if(i?.type==="function_call")window.nizaCalls.push({id:i.call_id,name:i.name});}catch{}});
   ch.send=function(value){try{const m=JSON.parse(value);if(m.type==="response.item.create"&&m.item?.type==="function_call_output"){const c=window.nizaCalls.find(c=>c.id===m.item.call_id);if(c){const output=JSON.parse(m.item.output);c.result={ok:output.ok,needsVoiceConfirmation:output.needsVoiceConfirmation,saved:output.saved,verified:output.verified,shown:output.shown};}}}catch{}return nativeSend(value);};
   return ch;
  };
 });
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==="/api/equipo")return route.fulfill({json:{entry:"personal",email:"dentista@example.invalid",profileComplete:true,hasClinics:false,space:{name:"Clínica ficticia",role:"titular",roleLabel:"Titular",inClinic:false,manage:true},spaces:[],invitations:[]}});
  if(url.pathname==="/api/aranceles")return route.fulfill({json:{prices:{},hidden:[],names:{},preferences:{}}});
  if(url.pathname==="/api/aranceles/custom"||url.pathname==="/api/presupuesto/protocolos")return route.fulfill({json:{items:[]}});
  const allowed=["/api/clinical","/api/live/session","/api/live/usage","/api/live/action","/api/live/budget-tariffs","/api/presupuesto/pdf"];
  if(url.pathname.startsWith("/api/")&&!allowed.includes(url.pathname))return route.fulfill({status:403,json:{error:"Integración aislada"}});
  if(allowed.includes(url.pathname)){
   const result=await fetch(base+url.pathname+url.search,{method:req.method(),headers:{origin:base,"Content-Type":"application/json"},...(req.method()==="GET"?{}:{body:req.postData()??"{}"})});
   return route.fulfill({status:result.status,headers:{"Content-Type":result.headers.get("content-type")??"application/json"},body:Buffer.from(await result.arrayBuffer())});
  }
  return route.continue();
 });
 await page.goto(origin+"/tests/browser/smart-budget-identity.html");
 const start=page.getByTestId("gpt-live-floating-start").or(page.getByTestId("niza-launcher-start"));
 await start.waitFor();
 await page.getByTestId("clinic-entry-gate").waitFor({state:"hidden"});
 await start.click();
 // Hard deadline starts as soon as the actual session is requested.
 deadline=setTimeout(()=>{void browser.close();},120000);
 await page.waitForFunction(()=>window.nizaEvents.includes("session.started"),{},{timeout:25000});
 const play=i=>page.evaluate(data=>window.playNizaFixture(data),clips[i]);
 await play(0);
 await page.getByRole("button",{name:"Añadir plan",exact:true}).waitFor({timeout:25000});
 await play(1);
 await page.waitForFunction(()=>Array.from(document.querySelectorAll("input")).some(x=>/Validación Niza/i.test(x.value))&&Array.from(document.querySelectorAll("input")).some(x=>/Control ficticio/i.test(x.value)),{},{timeout:25000});
 const before=await get("/report");assert.equal(before.budgets.length,1,"No save without explicit order");
 await play(2);
 await page.waitForFunction(()=>window.nizaCalls.some(x=>x.name==="save_budget_draft"&&x.result?.needsVoiceConfirmation===true),{},{timeout:20000});
 await play(3);
 await page.waitForFunction(()=>window.nizaCalls.some(x=>x.name==="save_budget_draft"&&x.result?.saved===true&&x.result?.verified===true),{},{timeout:25000});
 const report=await get("/report");const newBudget=report.budgets.filter(x=>x.id!==9);
 assert.equal(newBudget.length,1);assert.equal(newBudget[0].patient_id,77);assert.match(newBudget[0].title,/Validación Niza/i);
 const itemData=JSON.parse(newBudget[0].items),items=Array.isArray(itemData)?itemData:itemData.items;
 assert.equal(items.length,1);assert.match(items[0].label,/Control ficticio/i);assert.equal(items[0].amount,50000);
 assert.equal(report.budgets.find(x=>x.id===9).title,"Folio histórico ficticio");
 const finish=page.getByRole("button",{name:"Finalizar conversación",exact:true}).or(page.getByTestId("niza-compact-finish")).or(page.getByRole("button",{name:"Terminar conversación con Niza",exact:true}));
 if(await finish.isVisible())await finish.click();
 await page.waitForFunction(()=>window.nizaEvents.includes("session.closed"),{},{timeout:12000});
 const end=await get("/report");assert.equal(end.sessions.length,1);assert.equal(end.sessions[0].status,"final");
 console.log(JSON.stringify({NIZA_REAL_PASS:true,oneSession:true,correctPatient:true,oneBudget:true,exactPrice:true,confirmedByVoice:true,closed:true,seconds:end.sessions[0].billable_seconds}));
}finally{
 clearTimeout(deadline);
 await browser?.close().catch(()=>{});
 await api("/hangup",{}).catch(()=>{});
 await server.close();
 rmSync(tmp,{recursive:true,force:true});
}
