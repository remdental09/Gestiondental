import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
 import {runLiveComputer} from "./lib/live-computer.ts";
 import {draftViewRoute} from "./lib/niza-budget-coordinator.ts";
 import {OrderAfterStop} from "./lib/live-order-resume.ts";
 import {IncidentCapture} from "./lib/niza-audio-capture.ts";
 import {readRecording} from "./lib/niza-audio-incident.ts";
 Object.assign(window,{runLiveComputer,draftViewRoute,OrderAfterStop,IncidentCapture,readRecording});
`},bundle:true,write:false,define:{"process.env.NODE_ENV":'"production"'}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
try{
 for(const [profile,width,height] of [["PC",1366,768],["Android",412,915],["iPhone",390,844]]){
  const page=await browser.newPage({viewport:{width,height},isMobile:profile!=="PC",hasTouch:profile!=="PC"});
  await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><main><button>Inicio</button><div style="height:2400px"></div><button>Revisar marcas</button></main>'}));
  await page.goto("https://example.test/");
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(async profile=>{
    let clicks=0;document.addEventListener("click",()=>clicks++);
    const stop=new OrderAfterStop();stop.stop();stop.beginPhrase();stop.heard("Ármame un presupuesto",10,true);
    const route=draftViewRoute("show_budget_draft","{}","Muéstrame el borrador",1,1,"actual");
    const found=await runLiveComputer("look_at_screen",{query:"Revisar marcas"});
    const missing=await runLiveComputer("look_at_screen",{query:"Elemento ausente"});
    const clips=[];
    const capture=new IncidentCapture(Date.now()+30000,()=>"test",()=>undefined,async(e,b)=>{clips.push(b);return true;},()=>{},true);
    capture.frame(new Int16Array(3200).fill(400),true,true);capture.disconnect(true);
    capture.words(1,"mostrar",true);
    capture.observe({id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:profile==="PC"?"pc":profile==="iPhone"?"ios":"android",browser:profile==="iPhone"?"safari":"chrome",mode:profile==="PC"?"screen":"hands",tool:"open_patient_record",result:"selected",signal:"none",ms:0,requested:0,confirmed:0,checked:null,points:[]},1);
    capture.finish();
    const clip=clips.length&&readRecording(new Uint8Array(await clips[0].arrayBuffer()),Date.now(),true);
    return {cut:clip?.info.capture.cut,ready:stop.ready(3000),draft:JSON.parse(route.arguments).draftId,
      outside:found.message?.includes("fuera de la vista"),missing:missing.uiIssue,clicks,scrollY};
  },profile);
  assert.deepEqual(result,{cut:"overlap",ready:true,draft:"actual",outside:true,missing:"ui_missing",clicks:0,scrollY:0});
  console.log("OK",profile);await page.close();
 }
}finally{await browser.close();}
