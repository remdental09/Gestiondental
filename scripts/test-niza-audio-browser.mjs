// Recorrido de las 15:53, sin red, audio real ni acceso a fichas.
// El capturador y el lector son los de la aplicación. Solo se simulan PCM y servidor.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {mkdir} from "node:fs/promises";
const require=createRequire(import.meta.url);
const {chromium,webkit,devices}=require("playwright"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
  import {createRoot} from 'react-dom/client';
  import Library from './components/niza-voice-library';
  import {IncidentCapture} from './lib/niza-audio-capture';
  import {readRecording,reviewOnly} from './lib/niza-audio-incident';
  import {libraryEndpoint} from './lib/niza-voice-library';
  const calls=[],rows=[],data=new Map();
  const recorder=new IncidentCapture(Date.now()+30000,()=>"test",()=>undefined,async(e,body)=>{
    data.set(e.id,body);
    rows.push({id:e.id,at:e.at,meta:{tool:e.tool,platform:e.platform,result:e.result}});
    return true;
  },()=>{},true);
  recorder.model="gpt-live-1.2";
  const flow=crypto.randomUUID();
  for(const turn of [1,2,3]){
    const e={flow,at:Date.now(),id:crypto.randomUUID(),build:Date.now()-1000,platform:window.profile,browser:window.profile==="ios"?"safari":"chrome",
      mode:"hands",tool:"preview_agenda_block",result:"ready",signal:"none",ms:3809,requested:0,confirmed:0,checked:null,points:[]};
    recorder.frame(new Int16Array(turn===1?1024:3200).fill(400),true,true);
    recorder.words(turn,"bloquea",false);
    recorder.observe(e,turn);
    if(turn===2)recorder.incompatible(turn,"consulta de prueba");
    recorder.words(turn,"bloquea el domingo",true);
    recorder.observe({...e,id:crypto.randomUUID(),tool:"create_agenda_block",result:"verified"},turn);
  }
  recorder.finish();
  window.actions=calls;
  const get=window.fetch.bind(window);
  window.fetch=async(url,init)=>{
    if(url.startsWith("blob:"))return get(url,init);
    if(!url.startsWith(libraryEndpoint))throw Error("Destino inesperado");
    const action=url.slice(libraryEndpoint.length);calls.push(action);
    if(action==="status"){
      for(const row of rows){
        const bytes=new Uint8Array(await data.get(row.id).arrayBuffer());
        const entry=readRecording(bytes,Date.now(),true);
        await window.serveClip(row.id,btoa(String.fromCharCode(...bytes)));
        if(!entry)throw Error("Grabación no válida");
        row.meta.review=reviewOnly(entry.info)?"1":"0";
      }
      return Response.json({entries:rows,runs:[],on:true,since:Date.now(),goals:[]});
    }
    if(action==="open")return get(url,init);
    throw Error("Acción inesperada");
  };
  createRoot(document.querySelector('#app')).render(<Library/>);
`,loader:"tsx",resolveDir:process.cwd()},bundle:true,write:false,jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-30T15:00:00Z"'}});
const styles=(await readFile("app/desarrollador/simulacion/page.tsx","utf8")).split("<style>{`").at(-1).split("`}</style>")[0];
await mkdir("artifacts/niza-audio",{recursive:true});
for(const [profile,engine,options] of [["pc",chromium,{viewport:{width:1280,height:850}}],["android",chromium,devices["Pixel 7"]],["ios",webkit,devices["iPhone 15"]]]){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage(options);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    const files=new Map();
    await page.exposeFunction("serveClip",(id,base64)=>{files.set(id,Buffer.from(base64,"base64"));});
    await page.route("**/*",route=>{
      const req=route.request();
      if(req.url()==="http://localhost/api/live/voice-library?action=open"){
        const bytes=files.get(req.postDataJSON().id);
        assert.ok(bytes);
        return route.fulfill({contentType:"application/octet-stream",body:bytes,headers:{"Cache-Control":"private, no-store"}});
      }
      if(req.url()!=="http://localhost/")return route.abort();
      return route.fulfill({contentType:"text/html",body:
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+styles+'</style><main class="nsim" id="app"></main>'});
    });
    await page.goto("http://localhost/");
    await page.evaluate(p=>window.profile=p,profile);
    await page.addScriptTag({content:app.text});
    const rows=page.locator("details.record");
    await rows.nth(2).waitFor();
    for(let i=0;i<3;i++){
      const row=rows.nth(i);
      await row.locator("summary").scrollIntoViewIfNeeded();
      if(options.hasTouch)await row.locator("summary").tap();
      else await row.locator("summary").click();
      try{await row.locator("audio").waitFor();}
      catch(error){
        console.error(profile,errors,await row.evaluate(el=>({open:el.open,actions:window.actions,locks:!!navigator.locks,
          text:el.innerText,rect:el.querySelector("audio")?.getBoundingClientRect().toJSON()})));
        throw error;
      }
      const content=await row.innerText();
      assert.match(content,/Parcial de Live/);assert.match(content,/Final de Live/);
      assert.equal(await row.locator("li").count(),2);
      assert.equal(await row.locator("select").count(),i===2?1:0);
      if(i===0)assert.match(content,/Fragmento incompleto/);
      if(i===1)assert.match(content,/Respaldo incompatible descartado/);
      const duration=await row.locator("audio").evaluate(async a=>{
        const raw=await (await fetch(a.src)).arrayBuffer();
        const ctx=new OfflineAudioContext(1,16000,16000);
        return (await ctx.decodeAudioData(raw)).duration;
      });
      assert.ok(Math.abs(duration-(i===0?.064:.2))<.002);
      if(i===1)await page.screenshot({path:"artifacts/niza-audio/"+profile+".png",fullPage:true});
      await row.locator("summary").scrollIntoViewIfNeeded();
      if(options.hasTouch)await row.locator("summary").tap();
      else await row.locator("summary").click();
      await row.locator("audio").waitFor({state:"detached"});
    }
    assert.deepEqual(await page.evaluate(()=>window.actions),["status","open","open","open"]);
    assert.deepEqual(errors,[]);
    console.log(profile,engine.name(),"OK · WAV de 64 ms, incompatible aislado, orden completa y dos resultados por turno");
  }finally{await browser.close();}
}
