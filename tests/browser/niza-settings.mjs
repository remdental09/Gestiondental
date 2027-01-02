// node tests/browser/niza-settings.mjs con esbuild, playwright-core y Chromium.
// Módulos separados. Se interceptan todas las solicitudes, incluido el documento.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {basename} from "node:path";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {build}=require("esbuild");
const {outputFiles}=await build({
  stdin:{contents:`
    import {GptLivePanel} from "./components/gpt-live-panel";
    import {createRoot} from "react-dom/client";
    const app=createRoot(document.querySelector("#app"));
    window.panel=floating=>app.render(<GptLivePanel floating={floating}/>);
    window.panel(true);`,loader:"tsx",resolveDir:process.cwd()},
  write:false,bundle:true,splitting:true,format:"esm",outdir:"out",jsx:"automatic",
  define:{"process.env":"{}","process.env.NODE_ENV":'"production"'},
  plugins:[{name:"wasm",setup(b){
    b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));
    b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}));
  }}]
});
const files=new Map(outputFiles.map(f=>["/"+basename(f.path),f.contents]));
const chunk=/^\/niza-(voice-incidents|diagnostics)-.*\.js$/;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium"});
try{
  for(const offline of [false,true]){
    const page=await browser.newPage({serviceWorkers:"block"});
    page.setDefaultTimeout(10000);
    const requests=[],errors=[];
    const gate=Promise.withResolvers();
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const {pathname}=new URL(route.request().url());
      requests.push(pathname);
      if(pathname==="/")return route.fulfill({contentType:"text/html",body:'<div id="app"></div><script type="module" src="/stdin.js"></script>'});
      if(chunk.test(pathname)){
        await gate.promise;
        if(offline)return route.abort();
      }
      if(files.has(pathname))return route.fulfill({contentType:"text/javascript",body:Buffer.from(files.get(pathname))});
      if(pathname==="/api/live/usage")return route.fulfill({json:{appEstimate:{sessions:0,seconds:0,amountUsd:0}}});
      return route.fulfill({status:404,json:{error:"Servicio no simulado"}});
    });
    try{
      await page.goto("http://localhost/");
      await page.getByTestId("gpt-live-floating-start").waitFor();
      assert.equal(requests.filter(path=>chunk.test(path)).length,0);
      await page.evaluate(()=>window.panel(false));
      await page.getByText("Cargando diagnóstico de Niza…").waitFor();
      await page.getByText("Cargando historial de audio…").waitFor();
      gate.resolve();
      if(offline){
        await page.getByText(/No se pudo cargar el diagnóstico/).waitFor();
        await page.getByText(/No se pudo cargar el historial de audio/).waitFor();
      }else{
        await page.getByTestId("niza-diagnostics-run").waitFor();
        await page.getByTestId("voice-incidents").waitFor();
        assert.equal(await page.getByTestId("niza-diagnostics-developer").count(),0);
        await page.getByTestId("niza-diagnostics-run").click();
        await page.getByText(/No se pudo completar el diagnóstico/).waitFor();
      }
      assert.equal(requests.filter(path=>chunk.test(path)).length,2);
      await page.evaluate(()=>window.panel(true));
      await page.getByTestId("gpt-live-floating-start").waitFor();
      assert.ok(!requests.includes("/api/live/session"));
      assert.deepEqual(errors,[]);
      console.log("OK Configuración de Niza y vuelta al panel flotante",offline?"con módulos inaccesibles":"con módulos cargados");
    }catch(error){
      console.error({requests,errors});
      throw error;
    }finally{gate.resolve();await page.close();}
  }
}finally{await browser.close();}
