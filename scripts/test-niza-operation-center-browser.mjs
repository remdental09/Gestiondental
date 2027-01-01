// Solo datos sintéticos. Todas las solicitudes se interceptan localmente.
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {readFileSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {realPanel} from "../app/niza-real-incidents.ts";
import {recordOperations,operationReport,flowHistory} from "../app/niza-operations-db.ts";
import {recordEngine,engineReport} from "../app/niza-engine-health-db.ts";
import {watchReport} from "../app/niza-sideband-watch-db.ts";
import {readImpact} from "../app/niza-impact-db.ts";
import {readFilters} from "../lib/niza-operation-report.ts";

const root=process.env.NIZA_BROWSER_MODULES || process.cwd();
const require=createRequire(resolve(root,"package.json"));
const {chromium}=require("playwright");
const {build}=require("esbuild");
const {outputFiles}=await build({
  stdin:{contents:`
    import {createRoot} from "react-dom/client";
    import {NizaOperationCenter} from "./components/niza-operation-center";
    import SimulationPage from "./app/desarrollador/simulacion/page";
    createRoot(document.getElementById("panel")).render(location.pathname==="/desarrollador/simulacion"?<SimulationPage/>:<NizaOperationCenter/>);
  `,resolveDir:process.cwd(),loader:"tsx"},
  bundle:true,platform:"browser",format:"iife",write:false,jsx:"automatic",
  nodePaths:[resolve(root,"node_modules")],
});
mkdirSync("artifacts/niza-diagnostico",{recursive:true});
const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync("drizzle/0083_niza_operations.sql","utf8"));
 const db={prepare(query){const stmt=sqlite.prepare(query);return {bind(...v){return {all:()=>({results:stmt.all(...v)}),first:()=>stmt.get(...v)}}}},batch:s=>s.map(v=>v.all())};
 sqlite.exec(readFileSync("drizzle/0087_niza_engine_health.sql","utf8"));
 await recordEngine(db,{engine:"clinico",build:1,platform:"ios",bytes:229000,ms:3500,count:55,split:false,recovered:false,result:"engine_timeout"});
 let flow=crypto.randomUUID(),n=0;
 for(let platform of ['pc','android','ios']){
   flow=crypto.randomUUID()
   for(let [tool,result,signal,ms] of [['find_patient','identified','none',730],['open_patient_record','selected','none',600],['structure_clinical_evolution','ready','none',14871],['save_clinical_review','verified','none',865],['mark_teeth',platform==='android'?'mismatch':'verified',platform==='android'?'readback':'none',1800]]){
     let at=Date.now()-600000+n++*5000;
     await recordOperations(db,[{id:crypto.randomUUID(),flow,at,build:at-3600000,tool,result,signal,ms,platform,mode:platform==='pc'?'screen':'hands',browser:platform==='ios'?'safari':'chrome',requested:tool==='mark_teeth'?3:0,confirmed:tool==='mark_teeth'?3:0,checked:tool==='mark_teeth'?platform==='android'?1:3:null,points:[{stage:'queue',code:'ok',ms:30},{stage:'post_read',code:result==='mismatch'?'failed':'ok',ms:608},...(tool==='mark_teeth'&&platform==='android'?[{stage:'causal_trace',code:'ok',ms:0,timeline:{events:[['partial',-300],['call_received',0],['call_partial',1],['queue_enter',30],['gate_pass',100],['result',1800]],dropped:0}}]:[])]}])
   }
 }
 const voiceFlow=crypto.randomUUID();
 for(const [tool,result,signal,steps] of [
   ["fill_new_patient_form","continued","none",["intake_create"]],
   ["fill_new_patient_form","verified","none",["intake_check"]],
   ["document_email","mail_failed","recipient",["certificado","issued_check","recipient"]],
   ["document_email","mail_sent","none",["orden","issued_check","mail_ack"]],
 ]){
   await recordOperations(db,[{id:crypto.randomUUID(),flow:voiceFlow,at:Date.now()-50000+n++*1000,build:0,tool,result,signal,ms:450,platform:"ios",mode:"hands",browser:"safari",requested:0,confirmed:0,checked:null,points:steps.map(stage=>({stage,code:stage==="recipient"?"http_4xx":"ok",ms:30}))}]);
 }
 await recordOperations(db,[{id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now()-40*3600000,build:0,tool:"audio_route_check",result:"read",signal:"none",ms:0,platform:"pc",mode:"hands",browser:"edge",requested:0,confirmed:0,checked:null,points:[{stage:"side_connected",code:"ok",ms:0}]}]);
 // Fuera de las 24 h, para probar el cambio real de intervalo y las cinco tarjetas.
 const at=Date.now()-36*3600000;
 sqlite.exec("CREATE TABLE live_session_usage(created_at TEXT,day TEXT,status TEXT,estimated_cost_micros INTEGER)");
 sqlite.prepare("INSERT INTO live_session_usage VALUES(?,?,?,?)").run(new Date(at).toISOString(),"","final",240000);
 for(const retry of [false,true]){
   const points=["want_unlock_day",retry?"order_followup":"order_once","link_remove_agenda_block","order_elapsed",...(retry?["order_disruption"]:[])];
   await recordOperations(db,[{id:crypto.randomUUID(),flow:crypto.randomUUID(),at,build:0,tool:"intent_review",result:"intent_met",signal:"none",ms:12000,
     platform:"ios",mode:"hands",browser:"safari",requested:0,confirmed:0,checked:null,
     points:points.map(stage=>({stage,code:"ok",ms:stage==="order_elapsed"?5000:0}))}]);
 }
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
 try{
 for(let [name,width,height] of [['desktop',1440,1050],['android',360,800],['iphone',390,844],['small',320,680]]){
 const profile=name==="android"?"Pixel 7":name==="desktop"?"Desktop Chrome":"iPhone 13";
 const page=await browser.newPage({...require("playwright").devices[profile],viewport:{width,height}});let errors=[];
 let lab=false,authorized=true,enrolled=false;
 await page.addInitScript(()=>{
   Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async()=>{
     const ctx=new AudioContext(),source=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();
     source.connect(dest);source.start();await ctx.resume();return dest.stream;
   }}});
 });
 const unexpected=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route('**/*',async route=>{
    const u=new URL(route.request().url());let f=u.pathname,body='',contentType='text/javascript'
    if(lab&&f==='/api/live/operations'&&u.search==='?simulation=access'&&route.request().method()==='GET')
      return route.fulfill({status:authorized?200:403,json:authorized?{authorized,demoScope:"demo-local"}:{authorized}});
    if(lab&&f==='/api/live/simulation'){
      if(!authorized)return route.fulfill({status:403,json:{}});
      if(u.searchParams.has("real"))return route.fulfill({json:await realPanel(db,{head:async()=>null},u.searchParams.get("event")??undefined)});
      const op=u.searchParams.get("op");
      if(!op)return route.fulfill({json:{samples:enrolled?[{kind:"receta",expected:"save",expires:Date.now()+86400000}]:[]}});
      if(op!=="delete")assert.ok(route.request().postDataBuffer().length>=12000);
      if(op==="test")return route.fulfill({json:{state:"ok",heard:"save"}});
      if(op==="retain")assert.equal(route.request().headers()["x-lab-consent"],"nightly-7d");
      enrolled=op==="retain";return route.fulfill({json:{}});
    }
    // Al abrir el Centro solo se consultan las guías y el estado de la biblioteca de voz.
    if(lab&&authorized&&f==='/api/live/guides'&&!u.search&&route.request().method()==='GET')
      return route.fulfill({json:{scope:"demo-local",revision:"",guides:[]}});
    if(lab&&f==='/api/live/voice-library'&&u.search==='?action=status'&&route.request().method()==='POST')
      return authorized?route.fulfill({json:{on:false,since:null,entries:[],runs:[],goals:[],report:{examples:0,simulated:0,ok:0,step:0,other:0,none:0,regressions:0,recovered:0,confusions:[]}}}):route.fulfill({status:403,json:{}});
    if(lab&&!['/desarrollador/simulacion','/root'].includes(f)){
      unexpected.push(f);return route.abort();
    }
    if(f==='/'||f==='/desarrollador/simulacion'){contentType='text/html';body='<html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#f8f2ec;font:14px Arial;margin:0;padding:12px"><div id="panel"></div><script type=module src="/root"></script></body></html>'}
    else if(f==='/root')body=outputFiles[0].text;
    else if(f==='/api/live/engine-health')return route.fulfill({json:await engineReport(db)});
    else if(f==='/api/live/sideband-watch')return route.fulfill({json:{on:true,report:await watchReport(db)}});
    else if(f==='/api/live/operations'){
      if(u.searchParams.get("impact")==="1"){
        u.searchParams.delete("impact");
        return route.fulfill({json:await readImpact(db,readFilters(u.searchParams))});
      }
      let data=u.searchParams.get("flow")?await flowHistory(db,u.searchParams.get("flow")):await operationReport(db,readFilters(u.searchParams));
      contentType="application/json";body=JSON.stringify(data)
    }else return route.abort()
    return route.fulfill({body,contentType})
 });
 try{
 await page.goto('http://localhost/');await page.getByText("Incidencias frecuentes").waitFor({timeout:5000});
 const impact=page.getByTestId("niza-impact");
 await impact.getByText(/0 órdenes comprobadas/).waitFor({timeout:5000});
 const period=page.getByRole("combobox",{name:"Período",exact:true});
 await period.selectOption("7d");
 await impact.getByText(/2 órdenes comprobadas de 2/).waitFor({timeout:5000});
 const cards=impact.locator(".ni-grid>div");
 assert.equal(await cards.count(),5);
 assert.match(await cards.nth(0).innerText(),/50 %/);
 assert.match(await cards.nth(2).innerText(),/100 %/);
 assert.match(await cards.nth(4).innerText(),/0,12/);
 await impact.locator("summary").first().click();
 await impact.getByRole("button",{name:"Cronometrar"}).click();
 await impact.getByRole("button",{name:"Detener cronómetro"}).click();
 await impact.getByLabel("Segundos manuales").fill("35");
 await impact.getByText("Guardar referencia").click();
 assert.match(await cards.nth(3).innerText(),/1 min/);
 await impact.getByLabel("IA total",{exact:false}).fill("2");
 await impact.getByLabel("Infraestructura").fill("1,5");
 assert.match(await cards.nth(4).innerText(),/1,75/);
 assert.ok(await page.evaluate(()=>document.body.scrollWidth===innerWidth));
 await impact.screenshot({path:"artifacts/niza-diagnostico/"+name+"-indicadores.png"});
 await period.selectOption("24h");
 await impact.getByText(/0 órdenes comprobadas/).waitFor();
 await period.selectOption("7d");
 await impact.getByText(/2 órdenes comprobadas de 2/).waitFor();
 await cards.nth(3).getByText("1 min",{exact:true}).waitFor();
 assert.match(await cards.nth(4).innerText(),/0,12/);
 await impact.locator("summary").first().click();
 await impact.getByText("Quitar referencia").click();
 assert.match(await cards.nth(3).innerText(),/Sin referencia/);
 await period.selectOption("24h");
 await impact.getByText(/0 órdenes comprobadas/).waitFor();
 if(process.env.IMPACT_ONLY==="1"){
   assert.deepEqual(errors,[]);
   console.log("Indicadores OK",profile,width);
   await page.close();
   continue;
 }
 await page.getByText(/Motores de Niza.*1 por revisar/).click({timeout:5000});
 await page.getByText("Cerca de la referencia",{exact:false}).click();
 assert.ok(await page.getByText(/Sin respuesta 1/).isVisible());
 await page.getByText("Sideband · Observación activada").click();
 await page.getByText(/Última conexión: .* · PC\. En 30 días: 1 conexiones/).waitFor();
 await page.screenshot({path:'artifacts/niza-diagnostico/'+name+'.png',fullPage:true});
 assert.equal(await page.locator('.nd-row').count(),19);
 await page.getByRole('combobox',{name:'Plataforma',exact:true}).selectOption('android');
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===5);
 await page.getByRole('combobox',{name:'Resultado',exact:true}).selectOption('issues');
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===1);
 await page.getByText(/Ver recorrido/).first().click();
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===5);
 await page.getByText('Cronología del canal y coordinador').click();
 assert.ok(await page.getByText('Coordinador: llamada recibida').isVisible());
 assert.ok(await page.getByText('La relectura no acreditó el resultado.').isVisible());
 await page.locator('.nd-row summary').last().click();
 const dims=await page.evaluate(()=>[document.body.scrollWidth,innerWidth,...Array.from(document.querySelectorAll('.nd,.nd-list,.nd-row,.nd-cards,.nd-compare')).filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)]);
 assert.equal(dims[0],dims[1]);assert.equal(dims.length,2);
 await page.getByText('Volver a resultados').click();
 await page.getByRole('combobox',{name:'Navegador',exact:true}).selectOption('safari');
 await page.getByText(/Sin operaciones recibidas/).waitFor({timeout:2500});
 await page.getByText('Limpiar filtros').click();await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===19);
 await page.getByRole('button',{name:'Ingreso por voz'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===2);
 await page.getByRole('combobox',{name:'Tipo o etapa',exact:true}).selectOption('intake_create');
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===1);
 await page.getByRole('button',{name:'Documentos por voz'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===2);
 await page.getByRole('combobox',{name:'Tipo o etapa',exact:true}).selectOption('certificado');
 await page.locator('.nd-row').getByText('Envío fallido',{exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('.nd-row').length===1);
 await page.locator('.nd-row summary').click();
 assert.ok(await page.getByText(/Destinatario · Respuesta HTTP 4xx/).isVisible());
 assert.ok(await page.evaluate(()=>document.body.scrollWidth===innerWidth));
 await page.screenshot({path:'artifacts/niza-diagnostico/'+name+'-documentos.png',fullPage:true});
 const link=page.getByRole("link",{name:"Revisar incidente real"});
 const selected=sqlite.prepare("SELECT id FROM niza_operations WHERE result='mail_failed'").get();
 assert.equal(await link.getAttribute("href"),"/desarrollador/simulacion?evento="+selected.id);
 lab=true;
 await link.click();
 await page.getByText("Operación seleccionada").waitFor({timeout:6000});
 await page.getByText("Sin atribución",{exact:false}).last().waitFor({timeout:5000});
 assert.equal(await page.locator(".record[open]").count(),1);
 await page.getByText("Etapas de la operación",{exact:false}).click({timeout:5000});
 assert.ok(await page.evaluate(()=>document.body.scrollWidth===innerWidth));
 await page.screenshot({path:'artifacts/niza-diagnostico/'+name+'-simulacion.png',fullPage:true});
 await page.getByText("Ver últimas 24 horas").click();

 await page.waitForFunction(()=>document.querySelectorAll(".record").length===3);
 await page.waitForFunction(()=>sessionStorage.getItem("niza.demo.v1.scope")==="demo-local");
 assert.equal(await page.getByText("Preparar demostración",{exact:true}).count(),1);
 await page.locator("details.record").last().locator("summary").first().click();
 await page.getByText("Grabar mi voz · 8 s").click({timeout:5000});
 await page.getByText("Detener grabación").waitFor({timeout:5000});
 await page.waitForTimeout(950);
 await page.getByText("Detener grabación").click({timeout:5000});
 await page.getByText("Probar GPT Live 1.2").click({timeout:6000});
 await page.getByText(/Coincide con la orden/).waitFor({timeout:5000});
 await page.getByText("Activar 7 noches con esta muestra").click({timeout:5000});
 await page.getByText("Borrar muestra y desactivar").click({timeout:5000});
 await page.getByText("Voz nocturna desactivada.").waitFor({timeout:5000});
 assert.equal(enrolled,false);
 assert.ok(await page.evaluate(()=>document.body.scrollWidth===innerWidth));
 await page.reload();await page.getByText("Últimas 24 horas",{exact:true}).waitFor({timeout:5000});
 authorized=false;await page.reload();
 await page.getByText(/No se pudo verificar el acceso/).waitFor({timeout:5000});
 assert.equal(await page.locator(".nsim").count(),0);
 assert.deepEqual(unexpected,[]);
 console.log("Simulación OK",profile,width,"enlace exacto, consulta y privacidad sin red clínica");
 console.log(name,dims,'✓',errors);assert.equal(errors.length,0)
 }catch(e){console.log(errors);throw e}
 await page.close();
 }
 }finally{await browser.close()}
sqlite.close();

if(process.env.IMPACT_ONLY!=="1")await import("./test-niza-visual-history.mjs");
