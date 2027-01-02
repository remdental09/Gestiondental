import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {resolve} from "node:path";
const require=createRequire(process.env.NIZA_BROWSER_MODULES?resolve(process.env.NIZA_BROWSER_MODULES,"package.json"):import.meta.url);
const {build}=require("esbuild");
const {chromium,devices}=require("playwright");
const bundle=await build({stdin:{contents:`
  import {verifyDraftEditor,verifyEditor} from "./lib/niza-window-proof.ts";
  Object.assign(window,{verifyDraftEditor,verifyEditor});
`,resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"browser"});
const animation=readFileSync("app/globals.css","utf8").match(/@keyframes genie-open\s*\{[\s\S]*?\n\}/)?.[0];
assert.ok(animation);
const browser=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{});
try{
  for(const [name,profile] of [["PC",{viewport:{width:1400,height:900}}],["Android",devices["Pixel 7"]],["iPhone",devices["iPhone 13"]]]){
    const page=await browser.newPage({...profile,defaultBrowserType:"chromium",offline:true});
    await page.route("**/*",r=>r.abort());
    await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${animation}
      body{margin:0}
      #editor{position:fixed;inset:10%;background:white;--genie-dx:180vw;
        animation:genie-open .48s both paused}
      </style>
      <div id="editor" role="dialog" data-state="open" data-niza-budget-editor="key" data-niza-budget-bound-id="draft">
        <input value="original"><button>Guardar</button>
      </div>`);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(async()=>{
      const node=document.querySelector("#editor"),input=node.querySelector("input");
      input.value="local";
      let clicks=0,scrolls=0;
      document.addEventListener("click",()=>{clicks++;});
      const scroll=node.scrollIntoView.bind(node);
      node.scrollIntoView=opts=>{scrolls++;scroll(opts);};
      const valid=()=>node.isConnected;
      const before=await window.verifyEditor("key",valid,150);
      const proof=await window.verifyDraftEditor("key","draft",valid);
      const repeat=await window.verifyDraftEditor("key","draft",valid);
      // Un editor desplazado dentro de un contenedor conserva sus cambios locales.
      node.style.cssText="animation:none;position:absolute;top:180vh;bottom:auto;height:40vh";
      const moved=await window.verifyDraftEditor("key","draft",valid);
      const other=document.createElement("section");
      other.setAttribute("role","alertdialog");
      other.style.cssText="position:fixed;inset:0;background:white;z-index:2";
      document.body.append(other);
      const blocked=await window.verifyDraftEditor("key","draft",valid);
      return {before,proof,repeat,moved,blocked,clicks,scrolls,same:node.querySelector("input")===input,value:input.value};
    });
    const direct={visualVerified:true,editorRescueAttempted:false,editorRescued:false};
    const rescued={visualVerified:true,editorRescueAttempted:true,editorRescued:true};
    assert.deepEqual(result,{before:false,proof:rescued,repeat:direct,moved:rescued,blocked:{...direct,visualVerified:false},
      clicks:0,scrolls:1,same:true,value:"local"},name);
    console.log(name,"OK · apertura, desplazamiento, repetición, ventana superpuesta, conservación y cero clics");
    await page.close();
  }
}finally{await browser.close();}
