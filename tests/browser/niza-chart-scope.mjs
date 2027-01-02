// Revisor real y datos del laboratorio de test-niza-evolucion-dos-pasos-browser.
// La segunda orden llega después de cerrarse la ventana. Todas las rutas son locales.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles:[app]}=await build({
  stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {ClinicalDictation} from "./components/clinical-dictation";
    import {liveDictationBridge as bridge} from "./lib/live-dictation-bridge";
    import {emptyOdontogram} from "./app/clinical-data";
    import {structureTranscript} from "./lib/dictation/proposal";
    const name="Alba Ejemplo",scope="a".repeat(64);
    const db={viewer:{budgetCreationScope:scope},patients:[{id:42,name,history:"",allergies:""}],
      notes:[],calendarEvents:[],clinicalImages:[],budgets:[],payments:[],appointments:[],periodontalExams:{},toothStatuses:{42:emptyOdontogram()}};
    Object.assign(window,{bridge,db,structureTranscript,writes:[],seen:[]});
    const persist=async a=>{
      window.writes.push({action:a.action,scope:a.expectedBudgetScope===scope});
      if(a.action==="addNote"){
        const note={...a,id:500,date:a.clinicalDate,status:"vigente"};
        db.notes=[note];return {note};
      }
      const chart=db.toothStatuses[42]=structuredClone(db.toothStatuses[42]);
      if(a.action==="setToothStatus")chart.teeth[a.tooth]=a.status;
      if(a.action==="setCrownDetails")chart.crowns={...chart.crowns,[a.tooth]:{material:a.material,shade:a.shade||"",foundation:a.foundation}};
      return {odontogram:chart};
    };
    createRoot(document.querySelector("#app")).render(<ClinicalDictation prominent professionalScope={scope} patientId={42}
      patientName={name} odontogram={db.toothStatuses[42]} latestNote={null} persist={persist}
      onApplied={data=>window.seen.push(data.viewer?.budgetCreationScope===scope)}/>);
  `},
  write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"'}
});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium"});
try{
  for(const phase of ["before","after","same","denied","offline"]){
    const page=await browser.newPage({serviceWorkers:"block"});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    let checking=false,reads=0;
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<div id="app"></div>'});
      if(url.pathname==="/api/dictation/structure"){
        const proposal=await page.evaluate(text=>window.structureTranscript(text),req.postDataJSON().transcript);
        return route.fulfill({json:{engine:"laboratorio",model:"laboratorio",notice:null,aiError:null,proposal}});
      }
      if(url.pathname==="/api/clinical"){
        const db=await page.evaluate(()=>window.db);
        if(checking){
          reads++;
          if(phase==="denied")return route.fulfill({status:403,body:""});
          if(phase==="offline"&&reads===1)return route.fulfill({status:503,json:{error:"simulado"}});
          if(phase==="before"||phase==="after"&&reads>1)db.viewer.budgetCreationScope="b".repeat(64);
        }
        return route.fulfill({json:{...db,onlyPatient:42}});
      }
      return route.fulfill({json:{}});
    });
    await page.goto("http://localhost/");
    await page.addScriptTag({content:app.text});
    const prepared=await page.evaluate(()=>window.bridge.prepare({patientId:42,isCurrent:()=>true,waitForReviewer:true,
      transcript:"Evoluciona a Alba Ejemplo, se cementa corona de zirconio en la pieza 1.6. Control en una semana."}));
    assert.equal(prepared.prepared,true,prepared.message);
    await page.waitForFunction(id=>window.bridge.inspect(42,id).ready,prepared.reviewId);
    const saved=await page.evaluate(reviewId=>window.bridge.saveReview({patientId:42,reviewId,
      revision:window.bridge.inspect(42,reviewId).revision,isCurrent:()=>true,canCommit:()=>true}),prepared.reviewId);
    assert.equal(saved.verified,true,saved.message);
    assert.ok(saved.chartNext.question);
    await page.waitForFunction(()=>!window.bridge.isReviewOpen(42));
    checking=true;
    const apply=()=>page.evaluate(()=>window.bridge.saveChart({patientId:42,evolutionId:500,isCurrent:()=>true,canCommit:()=>true}));
    if(phase==="offline"){
      const first=await apply();
      assert.equal(first.retry,true);
      assert.equal(first.executed,false);
    }
    const result=await apply();
    const {writes,seen}=await page.evaluate(()=>({writes:window.writes,seen:window.seen}));
    const blocked=phase==="before"||phase==="denied";
    assert.deepEqual(writes.map(w=>w.action),blocked?["addNote"]:["addNote","setToothStatus","setCrownDetails"]);
    assert.equal(reads,blocked?1:phase==="offline"?3:2,phase);
    assert.ok(writes.every(w=>w.scope),"cada escritura conserva el ámbito de la evolución");
    assert.ok(seen.every(Boolean),"ninguna lectura de otro profesional llega a la ficha");
    assert.equal(result.verified,phase==="same"||phase==="offline");
    assert.equal(result.retry,undefined);
    if(blocked)assert.equal(result.executed,false);
    if(phase==="after")assert.equal(result.verificationFailed,true);
    assert.deepEqual(errors,[]);
    console.log("OK",phase);
    await page.close();
  }
}finally{await browser.close();}
