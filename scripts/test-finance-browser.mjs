// Real React panel with a fictitious finance report. No live financial data or bank account.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {readFileSync,readdirSync,mkdirSync} from "node:fs";
import {makeFinanceReport} from "../lib/finance-report.ts";
const require=createRequire(process.env.FINANCE_BROWSER_MODULES?resolve(process.env.FINANCE_BROWSER_MODULES,"package.json"):import.meta.url);
const {build}=require("esbuild"),{chromium}=require("playwright");
const bundle=await build({stdin:{contents:`
  import {createRoot} from 'react-dom/client';
  import {FinancePanel} from './components/finance-panel';
  createRoot(document.getElementById('app')).render(<FinancePanel onOpenPatient={()=>{}}/>);
`,resolveDir:process.cwd(),loader:"tsx"},write:false,bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const css="dist/client/_next/static/css/";
const style=readdirSync(css).filter(n=>n.endsWith(".css")).map(n=>readFileSync(css+n,"utf8")).join("\n");
const browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
mkdirSync("finance-browser-results",{recursive:true});
try{
 for(const width of [390,1280]){
  const p=await browser.newPage({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390});
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.route("**/*",route=>{
   const url=new URL(route.request().url());
   if(url.pathname==="/api/finanzas"){
    const from=url.searchParams.get("from"),to=url.searchParams.get("to");
    return route.fulfill({json:makeFinanceReport({
     budgets:[{id:1,patient_id:1,items:JSON.stringify([{label:"Control",amount:100000,doneOn:from}]),status:"vigente",author_id:"a",author_name:"Profesional A"}],
     patients:[{id:1,name:"Paciente de prueba"}],payments:[{id:1,patient_id:1,budget_id:1,amount:30000,method:"transferencia",paid_on:from}],movements:[],closures:[],events:[],adjustments:[]
    },from,to)});
   }
   return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>'});
  });
  await p.goto("http://localhost/");
  await p.addStyleTag({content:style});await p.addScriptTag({content:bundle.outputFiles[0].text});
  await p.getByText("Producción realizada",{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await p.screenshot({path:"finance-browser-results/resumen-"+width+".png",fullPage:true});
  await p.getByRole("button",{name:"Cuentas por cobrar",exact:true}).click();
  await p.getByRole("button",{name:"Paciente de prueba",exact:true}).waitFor();
  await p.getByRole("button",{name:"Conciliación bancaria",exact:true}).click();
  const date=await p.getByLabel("Fecha inicial").inputValue();
  await p.getByLabel("Movimientos bancarios").fill(date+";30000;PRUEBA");
  await p.getByRole("button",{name:"Comparar transferencias"}).click();
  await p.getByText("1 coincidencias únicas propuestas", {exact:false}).waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await p.screenshot({path:"finance-browser-results/conciliacion-"+width+".png",fullPage:true});
  assert.deepEqual(errors,[]);await p.close();
  console.log("OK finanzas",width);
 }
}finally{await browser.close();}
