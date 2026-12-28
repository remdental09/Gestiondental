// WebSocket real de navegador a workerd, D1 local y extremo Live simulado.
// Solo identificadores de laboratorio. Sin claves, micrófono ni red de producción.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {Miniflare} from "miniflare";
import {build} from "esbuild";
const require=createRequire(resolve(process.env.NIZA_BROWSER_MODULES||process.cwd(),"package.json"));
const {chromium,devices}=require("playwright");
async function bundle(contents,platform,format){
  const result=await build({stdin:{contents,resolveDir:process.cwd(),loader:"tsx"},platform,format,bundle:true,jsx:"automatic",write:false});
  return result.outputFiles[0].text;
}
const frontend=await bundle(`
 import {createRoot} from "react-dom/client";
 import {SidebandPilot} from "./components/niza-sideband-pilot";
 import {startSideband} from "./lib/niza-sideband-client";
 import {completeReviewReceipt} from "./lib/live-review-receipt";
 createRoot(document.getElementById("root")).render(<SidebandPilot inspect={s=>window.filter=s}/>);
 window.events=[];
 window.begin=async()=>{
   const {on}=await fetch("/api/live/sideband-watch").then(r=>r.json());
   const pilot=startSideband("live_lab",()=>true,(stage)=>events.push(stage),false,on);
   window.pilot=pilot;
   pilot?.received("call_lab","flow_lab");
 };
 window.complete=(primary,current)=>{
   const output=JSON.stringify(completeReviewReceipt("review",15,true,0));
   pilot.result("call_lab","save_clinical_review",7,output,primary,()=>current);
 };`,"browser","iife");
const worker=await bundle(`
 import {openPilot} from "./app/niza-sideband-server";
 import {watching,setWatching,watchReport} from "./app/niza-sideband-watch-db";
 const scope={owner:"test",space:"test",email:"a@example.test",developers:"a@example.test",role:"titular"};
 let sent=[];

 globalThis.fetch=async(url,options)=>{
   if(url!=="https://api.openai.com/v1/live/sessions/live_lab/attach"||options.headers.Upgrade!=="websocket")throw Error("Unexpected URL");
   const [client,server]=Object.values(new WebSocketPair());
   server.accept();
   const send=event=>server.send(JSON.stringify({type:"response.event",event_id:crypto.randomUUID(),delegation_id:"d",event}));
   server.addEventListener("message",msg=>{
     const e=JSON.parse(msg.data);sent.push(e.type);
     if(e.type==="response.create")send({type:"response.created",response:{id:"next"}});
   });
   send({type:"response.created",response:{id:"first"}});
   send({type:"response.output_item.done",item:{type:"function_call",call_id:"call_lab",name:"save_clinical_review",arguments:JSON.stringify({patientId:7,reviewId:"review"})}});
   send({type:"response.completed",response:{id:"first",status:"completed"}});
   return new Response(null,{status:101,webSocket:client});
 };
 export default {async fetch(req,env){
  const path=new URL(req.url).pathname;
  if(path==="/api/live/sideband")return openPilot(req,scope,env.DB,"local");
  if(path==="/api/live/sideband-watch"){
    if(req.method==="POST")return Response.json({on:await setWatching(env.DB,"test",(await req.json()).on)});
    return Response.json({on:await watching(env.DB,"test"),report:await watchReport(env.DB)});
  }
  if(path==="/events")return Response.json(sent);
  if(path==="/clear"){sent=[];return Response.json(true);}
  return new Response('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',{headers:{"content-type":"text/html"}});
 }}`,"browser","esm");
const mf=new Miniflare({modules:true,script:worker,compatibilityDate:"2026-05-22",d1Databases:{DB:"test-sideband"}});
let browser;
try{
 const db=await mf.getD1Database("DB");
 for(const path of ["drizzle/0083_niza_operations.sql","drizzle/0088_niza_sideband_returns.sql","drizzle/0089_niza_sideband_watch.sql"])for(const stmt of readFileSync(path,"utf8").split("--> statement-breakpoint"))await db.exec(stmt.trim().replaceAll("\n"," "));
 await db.exec("CREATE TABLE live_session_guard(owner_id,session_id,state,lease_until,hard_until); CREATE TABLE evolutions(owner_id,patient_id,id,status); INSERT INTO live_session_guard VALUES('test','live_lab','active',9999999999999,9999999999999); INSERT INTO evolutions VALUES('test',7,15,'vigente');");
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:["--no-sandbox"]});
 for(const profile of ["Desktop Chrome","Pixel 7","iPhone 13"]){
   const page=await browser.newPage(devices[profile]);
   page.setDefaultTimeout(8000);
   page.on("pageerror",e=>console.error(e.message));
   await page.goto(String(await mf.ready));
   await page.addScriptTag({content:frontend});
   await page.locator("summary").click();
   const select=page.getByRole("combobox");
   await page.waitForFunction(()=>!document.querySelector("select").disabled);
   assert.equal(await select.inputValue(),"off");
   await page.evaluate(()=>begin());
   assert.equal(await page.evaluate(()=>!!window.pilot),false);
   for(const [mode,primary,current] of [["observe",false,true],["recover",true,true],["recover",false,false],["recover",false,true]]){
     await page.evaluate(()=>fetch("/clear"));
     await db.exec("DELETE FROM niza_sideband_returns");
     await select.selectOption(mode);
     if(mode==="observe")await page.waitForFunction(()=>document.querySelector("summary").textContent.includes("Observación activada"));
     await page.evaluate(()=>{events.length=0;begin();});
     await page.waitForFunction(()=>events.includes("side_call"));
     await page.evaluate(([sent,ok])=>{complete(sent,ok);complete(false,true);},[primary,current]);
     const rescued=mode==="recover"&&!primary&&current;
     if(rescued)await page.waitForFunction(()=>events.includes("side_response"));
     await select.selectOption("off");
     await page.waitForFunction(()=>document.querySelector("summary").textContent.includes("Desactivado"));
     assert.deepEqual(await page.evaluate(()=>fetch("/events").then(r=>r.json())),rescued?["response.item.create","response.create"]:[]);
   }
   // Activada en la cuenta: sigue tras recargar, sin marca en el navegador y un día después.
   await select.selectOption("observe");
   await page.waitForFunction(()=>document.querySelector("summary").textContent.includes("Observación activada"));
   await page.evaluate(()=>localStorage.clear());
   await page.reload();
   await page.evaluate(()=>{const real=Date.now;Date.now=()=>real()+86400000;});
   await page.addScriptTag({content:frontend});
   await page.locator("summary").click();
   await page.waitForFunction(()=>document.querySelector("select").value==="observe");
   await page.evaluate(()=>begin());
   await page.waitForFunction(()=>events.includes("side_connected"));
   if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+"-"+profile.replaceAll(" ","-")+".png"});
   await select.selectOption("off");
   await page.waitForFunction(()=>document.querySelector("summary").textContent.includes("Desactivado"));
   await page.getByText("Envíos de respaldo").click();
   assert.equal(await page.evaluate(()=>window.filter),"side_sent");
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const rows=await db.prepare("SELECT points FROM niza_operations").all();
   assert.ok(rows.results.some(r=>r.points.includes("side_server_return")));
   assert.doesNotMatch(JSON.stringify(rows.results),/live_lab|call_lab|review|patientId/);
   console.log(profile,"OK · apagado, observar, canal normal, contexto vencido, retorno único, sigue activo tras recargar, filtro");
   await page.close();
 }
}finally{await browser?.close();await mf.dispose();}
