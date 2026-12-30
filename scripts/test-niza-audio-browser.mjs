// Recorrido de las 15:53, sin red, audio real ni acceso a fichas.
// El capturador y el lector son los de la aplicación. Solo se simulan PCM y servidor.
import {createServer} from "node:http";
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
  // Observar el Blob entregado al reproductor y su revocación. El lector
  // del simulador nunca hace un segundo GET de una URL local de WebKit.
  window.audioFiles=new Map();
  const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
  URL.createObjectURL=blob=>{const url=create(blob);window.audioFiles.set(url,blob);return url};
  URL.revokeObjectURL=url=>{window.audioFiles.delete(url);revoke(url)};
  const get=window.fetch.bind(window);
  window.fetch=async(url,init)=>{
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
  const files=new Map();
  const server=createServer(async(req,res)=>{
    if(req.url==="/"){
      res.setHeader("Content-Type","text/html; charset=utf-8");
      return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+styles+'</style><main class="nsim" id="app"></main>');
    }
    if(req.method==="POST"&&req.url==="/api/live/voice-library?action=open"){
      let body="";
      for await(const chunk of req)body+=chunk;
      const bytes=files.get(JSON.parse(body).id);
      if(bytes){
        res.writeHead(200,{"Content-Type":"application/octet-stream","Cache-Control":"private, no-store"});
        return res.end(bytes);
      }
    }
    res.writeHead(404);res.end();
  });
  const browser=await engine.launch();
  try{
    const page=await browser.newPage(options);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    await page.exposeFunction("serveClip",(id,base64)=>{files.set(id,Buffer.from(base64,"base64"));});
    await page.goto("http://127.0.0.1:"+server.address().port+"/");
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
        const file=window.audioFiles.get(a.src);
        if(!file||file.type!=="audio/wav")throw Error("El reproductor no recibió el WAV");
        const raw=await file.arrayBuffer();
        const ctx=new OfflineAudioContext(1,16000,16000);
        return (await ctx.decodeAudioData(raw)).duration;
      });
      assert.ok(Math.abs(duration-(i===0?.064:.2))<.002);
      if(i===1)await page.screenshot({path:"artifacts/niza-audio/"+profile+".png",fullPage:true});
      await row.locator("summary").scrollIntoViewIfNeeded();
      if(options.hasTouch)await row.locator("summary").tap();
      else await row.locator("summary").click();
      await row.locator("audio").waitFor({state:"detached"});
      await page.waitForFunction(()=>window.audioFiles.size===0);
    }
    assert.deepEqual(await page.evaluate(()=>window.actions),["status","open","open","open"]);
    assert.deepEqual(errors,[]);
    console.log(profile,engine.name(),"OK · WAV de 64 ms, incompatible aislado, orden completa y dos resultados por turno");
  }finally{server.close();await browser.close();}
}
