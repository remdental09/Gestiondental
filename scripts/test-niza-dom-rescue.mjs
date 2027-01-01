import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
const require = createRequire(process.env.NIZA_BROWSER_MODULES ? resolve(process.env.NIZA_BROWSER_MODULES, "package.json") : import.meta.url);
const {build} = require("esbuild");
const {chromium, devices} = require("playwright");
const bundle = await build({
  stdin:{contents:`
    import {checkTariffCycle,checkUniversalCycle} from "./scripts/check-niza-universal.mjs";
    Object.assign(window,{checkTariffCycle,checkUniversalCycle});
    import {checkBudgetEditCycle,checkBudgetReview} from "./scripts/check-niza-budget-edit-cycle.mjs";
    Object.assign(window,{checkBudgetEditCycle,checkBudgetReview});
    import {checkBudgetMail} from "./scripts/check-niza-budget-mail.mjs";
    window.checkBudgetMail=checkBudgetMail;
    import {checkDomRecovery} from "./scripts/check-niza-dom-recovery.mjs";
    import {checkWebContinuity} from "./scripts/check-niza-web-continuity.mjs";
    Object.assign(window,{checkDomRecovery,checkWebContinuity});
    import {runLiveComputer} from "./lib/live-computer";
    import {runLiveUi,readScreenDetails} from "./lib/live-ui";
    import {liveScreenState} from "./lib/live-screen";
    window.normalView=()=>liveScreenState({section:"prueba"},readScreenDetails()).domView;
    import {claimClinicalVoice} from "./lib/clinical-voice-owner";
    import {elementForRef} from "./lib/live-refs";
    Object.assign(window,{runLiveComputer,runLiveUi,claimClinicalVoice,elementForRef});
  `,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"browser"
});
const browser = await chromium.launch(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {});
try {
  for (const [profile, options] of [["PC",{viewport:{width:1440,height:900}}],["Android",devices["Pixel 7"]],["iPhone",devices["iPhone 13"]]]) {
    assert.ok(options);
    const page = await browser.newPage({...options,defaultBrowserType:"chromium"});
    // Origen seguro para generar identificadores de fila como en producción.
    // Playwright sirve la página en memoria e impide todas las salidas de red.
    const origin="https://presupuesto.invalid/";
    await page.route("**/*", route=>route.request().url()===origin
      ?route.fulfill({status:200,contentType:"text/html",body:"<!doctype html>"})
      :route.abort());
    await page.goto(origin);
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <button>Agenda</button><section role="dialog" aria-modal="true" style="position:fixed;inset:5%;background:white">
      <h2>Prueba simulada</h2><button id="close" aria-label="Cerrar ventana periodontal">×</button>
      <button disabled>Guardar</button><button hidden>Cancelar</button><button style="opacity:0">Listo</button>
      <button>Texto confidencial</button><input aria-label="Precio" value="123456">
      <span style="position:relative"><button>Editar</button><i style="position:absolute;inset:0"></i></span>
      <div data-testid="gpt-live-rescue"><button>Salir</button></div></section>`);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const coverage=await page.evaluate(()=>window.checkUniversalCycle());
    assert.ok(coverage.tools>140&&coverage.writes>40);
    assert.equal(await page.evaluate(()=>window.checkTariffCycle()),2);
    console.log(profile,"ciclo universal y alta corregida en voz y chat",coverage);
    assert.deepEqual(await page.evaluate(()=>window.checkBudgetReview()),{
      rows:1,amount:90000,tariff:120000,agreed:true,revoked:true,verified:1,unsupported:false
    },profile);
    console.log("OK edición, permiso y acuse de presupuesto",profile);
    assert.deepEqual(await page.evaluate(()=>window.checkBudgetEditCycle()),{retries:0,changes:[],guard:true},profile);
    assert.deepEqual(await page.evaluate(()=>window.checkBudgetMail()),{
      target:{patientId:7,budgetId:41},stops:11,drafts:"stop",reply:"Falta comprobar el envío del presupuesto."
    },profile);
    const data = await page.evaluate(async()=>{
      let clicks=0, captures=0;
      document.addEventListener("click",()=>clicks++);
      Object.defineProperty(navigator,"mediaDevices",{value:{getDisplayMedia(){captures++;throw Error("No pedir video");}}});
      const initial=window.normalView();
      const ask=()=>window.runLiveComputer("look_at_screen",{query:"inexistente"});
      const result=await ask();
      const map=result.domRescue;
      const close=map?.controls.find(c=>c.control==="cerrar ventana periodontal");
      const identified=!!close && window.elementForRef(close.ref)===document.querySelector("#close");
      const list=await window.runLiveUi("list_buttons",{query:"inexistente"});
      const ok=await window.runLiveComputer("find_ui_element",{query:"Cerrar ventana periodontal"});
      const release=window.claimClinicalVoice();
      const paused=await ask(), suppressed=!window.normalView();release();
      const section=document.querySelector("section");
      section.setAttribute("data-niza-private","");
      const blocked=await ask(), privateView=!window.normalView();section.removeAttribute("data-niza-private");
      section.querySelector("#close").remove();
      const updated=await ask();
      return {initial,suppressed,privateView,map,identified,list:!!list.domRescue,without:[ok,paused,blocked].every(x=>!x.domRescue),
        stale:!!updated.domRescue&&!updated.domRescue.controls.some(c=>c.ref===close?.ref),
        clicks,captures,original:result.uiIssue,draft:document.querySelector("input").value};
    });
    assert.ok(data.suppressed && data.privateView);
    assert.equal(data.initial.scope,"ventana activa");
    assert.ok(data.initial.controls.some(c=>c.control==="cerrar ventana periodontal"&&c.ref));
    assert.ok(data.initial.controls.some(c=>c.control==="guardar"&&c.state==="deshabilitado"&&!c.ref));
    assert.doesNotMatch(JSON.stringify(data.initial),/confidencial|123456|agenda|cancelar|listo|salir|editar/i);
    assert.equal(data.map?.scope,"ventana activa");
    assert.ok(data.identified && data.list && data.without && data.stale);
    assert.equal(data.original,"ui_missing");
    assert.equal(data.clicks+data.captures,0);
    assert.equal(data.draft,"123456");
    assert.doesNotMatch(JSON.stringify(data.map),/confidencial|123456|agenda|cancelar|listo|salir/i);
    for (const [label,state] of [["guardar","deshabilitado"],["editar","cubierto"]]){
      const control=data.map.controls.find(c=>c.control===label);
      assert.equal(control?.state,state);
      assert.equal(control.ref,undefined);
    }
    console.log("OK rescate DOM",profile,data.map.controls.length);
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">');
    const modules=await page.evaluate(async()=>{
      const results=[];
      for(const label of ["Agenda","Presupuestos","Odontograma","Periodontograma","Imágenes","Pagos","Recetas","Configuración","Dictar nueva evolución"]){
        const button=document.createElement("button");
        button.textContent=label;
        document.body.replaceChildren(button);
        const view=window.normalView();
        const ref=view?.controls[0]?.ref;
        if(!ref||window.elementForRef(ref)!==button||view.scope!=="vista actual")throw Error(label);
        results.push(ref);
      }
      let clicks=0;
      const current=document.querySelector("button");
      current.onclick=()=>clicks++;
      current.textContent="Guardar";
      const stale=await window.runLiveComputer("click",{ref:results.at(-1)});
      document.body.innerHTML='<label for="money">Precio</label><input id="money" value="789321"><div role="menu" id="panel" style="position:fixed;top:80px;background:white"><button role="menuitem">Imprimir</button></div><button aria-expanded="true" aria-controls="panel">Menú</button>';
      const menu=window.normalView();
      document.querySelector("#panel").remove();
      const field=window.normalView();
      document.body.replaceChildren();
      return {count:new Set(results).size,stale:stale.uiIssue,clicks,menu,field};
    });
    assert.equal(modules.count,9);
    assert.equal(modules.stale,"ui_stale");
    assert.equal(modules.clicks,0);
    assert.deepEqual(modules.menu.controls.map(c=>c.control),["imprimir"]);
    assert.ok(modules.field.controls.some(c=>c.control==="precio" && c.ref));
    assert.doesNotMatch(JSON.stringify(modules.field),/789321/);
    console.log("OK DOM principal",profile,modules.count,"vistas, menú, referencia obsoleta sin clic");
    await page.evaluate(()=>window.checkDomRecovery());
    await page.evaluate(()=>window.checkWebContinuity());
    console.log("OK interrupción y reanudación web",profile);
    await page.close();
  }
} finally {await browser.close();}
