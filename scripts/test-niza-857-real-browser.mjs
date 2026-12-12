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
 "Busca al paciente Alfa Ficticio y abre sus presupuestos.",
 "Crea un presupuesto nuevo. El título es Plan Alfa.",
 "Agrega una prestación Control ficticio. Precio unitario cincuenta mil pesos.",
 "Guarda este presupuesto.",
 "Sí, confirmo el guardado."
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
  window.nizaCalls=[];window.nizaEvents=[];window.nizaLastVoice=0;window.nizaLastTool=0;window.nizaTranscripts=[];window.nizaClosedReason=null;
  const nativeSetRemote=RTCPeerConnection.prototype.setRemoteDescription;
  RTCPeerConnection.prototype.setRemoteDescription=function(...args){
   this.addEventListener("track",e=>{
    if(e.track.kind!=="audio"||!audio.context)return;
    const source=audio.context.createMediaStreamSource(new MediaStream([e.track]));
    const analyser=audio.context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
    const samples=new Float32Array(analyser.fftSize);
    const timer=setInterval(()=>{if(this.connectionState==="closed"){clearInterval(timer);source.disconnect();return;}analyser.getFloatTimeDomainData(samples);let sum=0;for(const sample of samples)sum+=sample*sample;if(Math.sqrt(sum/samples.length)>0.006)window.nizaLastVoice=Date.now();},80);
   },{once:true});
   return nativeSetRemote.apply(this,args);
  };
  const nativeCreate=RTCPeerConnection.prototype.createDataChannel;
  RTCPeerConnection.prototype.createDataChannel=function(...args){
   const ch=nativeCreate.apply(this,args),nativeSend=ch.send.bind(ch);
   ch.addEventListener("message",e=>{try{const m=JSON.parse(e.data);if(typeof m.type==="string")window.nizaEvents.push(m.type);if(m.event?.type)window.nizaEvents.push(m.event.type);if(m.type==="session.output_audio.delta"||/session\.output_transcript/.test(m.type))window.nizaLastVoice=Date.now();if(m.type==="session.closed")window.nizaClosedReason=m.reason;if(/session\.(input|output)_transcript/.test(m.type)){const t=m.delta??m.text??m.transcript;if(typeof t==="string"){const role=m.type.includes("input_")?"input":"output";const last=window.nizaTranscripts.at(-1);if(last?.role===role&&m.type.endsWith(".delta"))last.text=(last.text+t).slice(-900);else window.nizaTranscripts.push({role,text:t.slice(0,900)});if(window.nizaTranscripts.length>40)window.nizaTranscripts.shift();}}const i=m.event?.item;if(m.event?.type==="response.output_item.done"&&i?.type==="function_call"&&!window.nizaCalls.some(x=>x.id===i.call_id))window.nizaCalls.push({id:i.call_id,name:i.name});}catch{}});
   ch.send=function(value){try{const m=JSON.parse(value);if(m.type==="response.item.create"&&m.item?.type==="function_call_output"){const c=window.nizaCalls.find(c=>c.id===m.item.call_id);if(c){const output=JSON.parse(m.item.output);window.nizaLastTool=Date.now();c.result={ok:output.ok,needsVoiceConfirmation:output.needsVoiceConfirmation,saved:output.saved,verified:output.verified,shown:output.shown,question:typeof output.question==="string"?output.question.slice(0,400):undefined,reason:typeof output.message==="string"?output.message.slice(0,180):undefined};}}}catch{}return nativeSend(value);};
   return ch;
  };
 });
 await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==="/api/equipo")return route.fulfill({json:{entry:"personal",email:"dentista@example.invalid",profileComplete:true,hasClinics:false,space:{name:"Clínica ficticia",role:"titular",roleLabel:"Titular",inClinic:false,manage:true},spaces:[],invitations:[]}});
  if(url.pathname==="/api/aranceles")return route.fulfill({json:{prices:{},hidden:[],names:{},preferences:{}}});
  if(url.pathname==="/api/aranceles/custom"||url.pathname==="/api/presupuesto/protocolos")return route.fulfill({json:{items:[]}});
  const allowed=["/api/clinical","/api/live/session","/api/live/usage","/api/live/action","/api/live/budget-tariffs","/api/presupuesto/pdf","/api/anamnesis"];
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
 const waitQuiet=async()=>page.waitForFunction(()=>!window.nizaEvents.includes("session.closed")&&window.nizaCalls.every(x=>x.result)&&Date.now()-Math.max(window.nizaLastVoice,window.nizaLastTool)>1300,{},{timeout:26000});
 const play=async i=>{
  // Do not speak over the model while it is still answering the previous turn.
  // Keep the production idle timeout unchanged.
  await waitQuiet();
  console.log("Synthetic spoken turn",i+1);
  await page.evaluate(data=>window.playNizaFixture(data),clips[i]);
 };
 await page.waitForTimeout(2200);
 await play(0);
 await page.getByRole("button",{name:"Añadir plan",exact:true}).waitFor({timeout:25000});
 console.log("Patient budget screen reached.");
 await play(1);
 await page.waitForFunction(()=>window.nizaCalls.some(x=>x.name==="open_budget_draft"&&x.result?.ok===true),{},{timeout:22000});
 const titleInput=page.getByPlaceholder("Plan de tratamiento",{exact:true});
 await titleInput.waitFor({state:"visible"});
 assert.equal((await titleInput.inputValue()).trim().toLocaleLowerCase("es"),"plan alfa","Voice transcription or title mismatch: inspect synthetic transcript");
 console.log("New draft title verified.");
 await play(2);
 await page.waitForFunction(()=>Array.from(document.querySelectorAll("input")).some(x=>/Control ficticio/i.test(x.value)),{},{timeout:22000});
 const before=await get("/report");assert.equal(before.budgets.length,1,"No save without explicit order");
 console.log("Draft visible; database still has exactly one historical budget.");
 // Niza can offer the save confirmation as soon as the last row is added.
 // Never issue a redundant save request while the actual question is being spoken.
 const questionPending=()=>page.evaluate(()=>window.nizaCalls.some(x=>x.name==="save_budget_draft"&&x.result?.needsVoiceConfirmation===true));
 await waitQuiet();
 if(!(await questionPending())){
   console.log("No pending confirmation; sending explicit save request.");
   await page.evaluate(data=>window.playNizaFixture(data),clips[3]);
 }else console.log("Niza already requested confirmation; redundant save instruction omitted.");
 await page.waitForFunction(()=>window.nizaCalls.some(x=>x.name==="save_budget_draft"&&x.result?.needsVoiceConfirmation===true),{},{timeout:22000});
 const question=await page.evaluate(()=>window.nizaCalls.filter(x=>x.name==="save_budget_draft"&&x.result?.needsVoiceConfirmation===true).at(-1)?.result?.question);
 assert.match(question??"",/Alfa/i);assert.match(question??"",/50[.\s]?000/);assert.match(question??"",/plan alfa/i);

 console.log("Real voice confirmation requested; no prior write authorized.");
 assert.equal((await get("/report")).budgets.length,1);
 await play(4);
 console.log("Spoken confirmation delivered.");
 await page.waitForFunction(()=>window.nizaCalls.some(x=>x.name==="save_budget_draft"&&x.result?.saved===true&&x.result?.verified===true),{},{timeout:25000});
 const report=await get("/report");const newBudget=report.budgets.filter(x=>x.id!==9);
 assert.equal(newBudget.length,1);assert.equal(newBudget[0].patient_id,77);assert.equal(newBudget[0].title.trim().toLocaleLowerCase("es"),"plan alfa");
 const itemData=JSON.parse(newBudget[0].items),items=Array.isArray(itemData)?itemData:itemData.items;
 assert.equal(items.length,1);assert.match(items[0].label,/Control ficticio/i);assert.equal(items[0].amount,50000);
 assert.equal(report.budgets.find(x=>x.id===9).title,"Folio histórico ficticio");
 const finish=page.getByRole("button",{name:"Finalizar conversación",exact:true}).or(page.getByTestId("niza-compact-finish")).or(page.getByRole("button",{name:"Terminar conversación con Niza",exact:true}));
 if(await finish.isVisible())await finish.click();
 await page.waitForFunction(()=>window.nizaEvents.includes("session.closed"),{},{timeout:12000});
 let end=await get("/report");for(let i=0;i<20&&end.sessions[0]?.status!=="final";i++){await page.waitForTimeout(250);end=await get("/report");}assert.equal(end.sessions.length,1);assert.equal(end.sessions[0].status,"final");
 console.log(JSON.stringify({NIZA_REAL_PASS:true,oneSession:true,correctPatient:true,oneBudget:true,exactPrice:true,confirmedByVoice:true,closed:true,seconds:end.sessions[0].billable_seconds}));
}catch(error){
 if(page&&!page.isClosed()){
  const evidence=await page.evaluate(()=>({events:window.nizaEvents?.slice(-40),closedReason:window.nizaClosedReason,transcripts:window.nizaTranscripts?.slice(-16),calls:window.nizaCalls?.map(({name,result})=>({name,result})),alerts:Array.from(document.querySelectorAll('[role="alert"]')).map(x=>x.textContent?.slice(0,140))})).catch(()=>null);
  console.log("NIZA_SYNTHETIC_DIAGNOSTICS",JSON.stringify(evidence));
 }
 const state=await get("/report").catch(()=>null);
 console.log("NIZA_DB_COUNTS",JSON.stringify(state?{budgets:state.budgets.length,wrongPatient:state.budgets.filter(x=>x.patient_id===78).length,sessions:state.sessions.map(x=>({status:x.status,seconds:x.billable_seconds}))}:null));
 throw error;
}finally{
 clearTimeout(deadline);
 await browser?.close().catch(()=>{});
 const close=await api("/hangup",{}).catch(()=>null);console.log("NIZA_CLEANUP",close?JSON.stringify(await close.json().catch(()=>null)):"unverified");
 await server.close();
 rmSync(tmp,{recursive:true,force:true});
}
