import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
const require = createRequire(process.env.NIZA_BROWSER_MODULES ? resolve(process.env.NIZA_BROWSER_MODULES, "package.json") : import.meta.url);
const {build} = require("esbuild");
const {chromium, devices} = require("playwright");
const bundle = await build({
  stdin:{contents:`
    import {checkDomRecovery} from "./scripts/check-niza-dom-recovery.mjs";
    import {checkWebContinuity} from "./scripts/check-niza-web-continuity.mjs";
    Object.assign(window,{checkDomRecovery,checkWebContinuity});
    import {runLiveComputer} from "./lib/live-computer";
    import {runLiveUi} from "./lib/live-ui";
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
    await page.route("**/*", route=>route.abort());
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <button>Agenda</button><section role="dialog" aria-modal="true" style="position:fixed;inset:5%;background:white">
      <h2>Prueba simulada</h2><button id="close" aria-label="Cerrar ventana periodontal">×</button>
      <button disabled>Guardar</button><button hidden>Cancelar</button><button style="opacity:0">Listo</button>
      <button>Texto confidencial</button><input aria-label="Precio" value="123456">
      <span style="position:relative"><button>Editar</button><i style="position:absolute;inset:0"></i></span>
      <div data-testid="gpt-live-rescue"><button>Salir</button></div></section>`);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const data = await page.evaluate(async()=>{
      let clicks=0, captures=0;
      document.addEventListener("click",()=>clicks++);
      Object.defineProperty(navigator,"mediaDevices",{value:{getDisplayMedia(){captures++;throw Error("No pedir video");}}});
      const ask=()=>window.runLiveComputer("look_at_screen",{query:"inexistente"});
      const result=await ask();
      const map=result.domRescue;
      const close=map?.controls.find(c=>c.control==="cerrar ventana periodontal");
      const identified=!!close && window.elementForRef(close.ref)===document.querySelector("#close");
      const list=await window.runLiveUi("list_buttons",{query:"inexistente"});
      const ok=await window.runLiveComputer("find_ui_element",{query:"Cerrar ventana periodontal"});
      const release=window.claimClinicalVoice();
      const paused=await ask();release();
      const section=document.querySelector("section");
      section.setAttribute("data-niza-private","");
      const blocked=await ask();section.removeAttribute("data-niza-private");
      section.querySelector("#close").remove();
      const updated=await ask();
      return {map,identified,list:!!list.domRescue,without:[ok,paused,blocked].every(x=>!x.domRescue),
        stale:!!updated.domRescue&&!updated.domRescue.controls.some(c=>c.ref===close?.ref),
        clicks,captures,original:result.uiIssue,draft:document.querySelector("input").value};
    });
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
    await page.evaluate(()=>window.checkDomRecovery());
    await page.evaluate(()=>window.checkWebContinuity());
    console.log("OK interrupción y reanudación web",profile);
    await page.close();
  }
} finally {await browser.close();}
