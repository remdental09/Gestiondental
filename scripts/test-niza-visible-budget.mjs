import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require=createRequire(process.env.NIZA_BROWSER_MODULES?resolve(process.env.NIZA_BROWSER_MODULES,"package.json"):import.meta.url);
const {build}=require("esbuild");
const {chromium,devices}=require("playwright");
const bundle=await build({stdin:{contents:`
  import {runLiveComputer} from "./lib/live-computer.ts";
  import {runLiveUi} from "./lib/live-ui.ts";
  import {verifyListedDraft} from "./lib/niza-window-proof.ts";
  import {draftViewRoute} from "./lib/niza-budget-coordinator.ts";
  Object.assign(window,{runLiveComputer,runLiveUi,verifyListedDraft,draftViewRoute});
`,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"browser"});
const browser=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{});
try{
  for(const [profile,options] of [["PC",{viewport:{width:1440,height:900}}],["Android",devices["Pixel 7"]],["iPhone",devices["iPhone 13"]]]){
    const page=await browser.newPage({...options,defaultBrowserType:"chromium"});
    await page.route("**/*",r=>r.abort());
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><section data-niza-budget-draft-list="4"><li data-niza-budget-draft-id="one"><button>Abrir</button></li></section>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(async()=>{
      const button=document.querySelector("button");
      let clicks=0,bound="one";
      button.onclick=()=>{
        clicks++;
        const d=document.createElement("div");
        d.setAttribute("role","dialog");
        d.setAttribute("aria-modal","true");
        d.dataset.nizaBudgetEditor="editor";
        d.dataset.nizaBudgetBoundId=bound;
        d.style.cssText="position:fixed;inset:12%;background:white";
        d.innerHTML='<h2>Nuevo plan de tratamiento</h2><input value="local">';
        setTimeout(()=>document.body.append(d),120);
      };
      const args={label:"Abrir",expect:"Borrador de presupuesto"};
      const target=window.draftViewRoute("click",JSON.stringify(args),"Muéstramelo. Muéstramelo, que no lo veo",4,4,"one");
      const verified=await window.runLiveComputer("click",args);
      const wrong=await window.verifyListedDraft("two",100);
      const dialog=document.querySelector("[role=dialog]");
      const cover=document.createElement("div");
      cover.style.cssText="position:fixed;inset:0;z-index:100;background:white";
      document.body.append(cover);
      const covered=await window.verifyListedDraft("one",100);
      cover.remove();
      const value=dialog.querySelector("input").value;
      dialog.remove();
      const press=await window.runLiveUi("press_button",{label:"Abrir"});
      document.querySelector("[role=dialog]")?.remove();
      const byTitle={label:"Abrir",expect:"Nuevo plan de tratamiento"};
      const sameTitle=await window.runLiveComputer("click",byTitle);
      document.querySelector("[role=dialog]")?.remove();
      bound="two";
      const otherDraft=await window.runLiveComputer("click",byTitle);
      document.querySelector("[role=dialog]")?.remove();
      button.parentElement.removeAttribute("data-niza-budget-draft-id");
      const blind=await window.runLiveComputer("click",args);
      return {route:target?.name,verified:verified.visualVerified,wrong:wrong.verified,covered:covered.verified,value,
        press:press.visualVerified,sameTitle:sameTitle.visualVerified,otherDraft:otherDraft.verified,blind:blind.pressed,clicks};
    });
    console.log(profile,result);
    assert.deepEqual(result,{route:"show_budget_draft",verified:true,wrong:false,covered:false,value:"local",press:true,sameTitle:true,otherDraft:false,blind:false,clicks:4},profile);
    await page.close();
  }
}finally{await browser.close()}
