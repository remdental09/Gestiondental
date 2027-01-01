// Panel y Centro de Simulación reales; micrófono sintético, GPT-Live y servidor simulados. Sin datos reales.
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {readRecording} from "../lib/niza-audio-incident.ts";
import {goalChoices,libraryReport} from "../lib/niza-voice-library.ts";
const require=createRequire(import.meta.url),{chromium}=require("playwright-core"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {FlowEvidence} from './components/niza-voice-library';
 import SimulationPage from './app/desarrollador/simulacion/page';
 import {createRoot} from 'react-dom/client';
 const root=createRoot(document.querySelector('#app'));
 window.showPanel=(ready=true)=>root.render(<GptLivePanel browserDeveloper={ready} taskScope={"a".repeat(64)} floating recordsReady screen={{section:'Pacientes',tab:'Evoluciones',patient:'Ficha Ficticia',patientId:101}}/>);
 window.showFlow=flow=>root.render(<FlowEvidence flow={flow}/>);
 window.showCenter=()=>root.render(<SimulationPage/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",tsconfig:"tsconfig.json",
 define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-25T19:23:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"t",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}));}}]});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/opt/pw-browsers/chromium",args:["--no-sandbox"]});
const shots=process.env.CAPTURE;
const devices={
 Android:{userAgent:"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",viewport:{width:412,height:915},isMobile:true,hasTouch:true},
 iPhone:{userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",viewport:{width:390,height:850},isMobile:true,hasTouch:true},
 PC:{userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",viewport:{width:1280,height:850}},
};
async function run(name,allowed){
  const page=await browser.newPage({...devices[name],deviceScaleFactor:2});page.setDefaultTimeout(9000);
  const errors=[],stored=[],receipts=new Set();let arms=0,attempts=0,on=allowed,runs=[],failedOpen=false;page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:/,async route=>{
    const req=route.request(),url=new URL(req.url()),json=v=>route.fulfill({json:v});
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
    if(url.pathname==="/api/live/operations"){
      if(req.method()==="GET")return json({authorized:true});
      const rows=req.postDataJSON();if(process.env.TRACE)console.log(name,rows.map(e=>[e.tool,e.result,e.points.map(p=>p.stage)]));for(const e of rows)receipts.add(e.id+e.result);
      return json({recorded:true,receipts:rows.map(({id,result})=>({id,result}))});
    }
    if(url.pathname==="/api/live/simulation")return json(url.searchParams.has("real")?{at:Date.now(),total:0,flows:0,truncated:false,excluded:0,cases:[],offset:0}:{samples:[]});
    if(url.pathname==="/api/live/voice-library"){
      const action=url.searchParams.get("action");
      if(action==="arm")arms++;
      if(action==="arm"&&name==="iPhone")await new Promise(resolve=>setTimeout(resolve,1700));
      if(action==="arm")return json(on?{scope:"b".repeat(64),grant:"pase",until:Date.now()+3600000}:{off:true});
      if(action==="store"){
        assert.equal(req.headers()["x-niza-grant"],"pase");
        const body=req.postDataBuffer(),r=readRecording(body,Date.now(),true);
        assert.ok(r&&receipts.has(r.info.event.id+r.info.event.result),"audio válido y con acuse");
        if(++attempts===1&&name==="Android")return route.fulfill({status:503,body:"{}"});
        stored.push({body,info:r.info});return json({ok:true});
      }
      if(action==="evidence"){
        const e=stored[0].info.event;
        assert.deepEqual(req.postDataJSON(),{id:e.flow});
        return json({runs,entries:[{id:e.id,at:e.at,meta:{tool:e.tool,result:e.result,platform:e.platform}}]});
      }
      if(action==="enable"){assert.equal(req.postDataJSON().consent,true);on=true;return json({ok:true});}
      if(action==="open"&&!failedOpen){failedOpen=true;return route.fulfill({status:503,body:"{}"});}
      if(action==="open")return route.fulfill({body:stored.find(s=>s.info.event.id===req.postDataJSON().id).body,contentType:"application/octet-stream"});
      if(action==="goal"||action==="replay"){
        const {id,at,expected}=req.postDataJSON(),old=runs.find(r=>r.id===id);
        const next=action==="goal"?{id,at,expected,manual:true,build:0,ranAt:0}:{...old,outcome:"ok",heard:old.expected,ranAt:Date.now(),build:1};
        runs=[...runs.filter(r=>r.id!==id),next];return json({run:next});
      }
      return json({canReview:true,on,since:on?Date.now():null,runs,report:libraryReport(runs),goals:goalChoices(),
        entries:stored.map(({info:{event:e}})=>({id:e.id,at:e.at,meta:{tool:e.tool,result:e.result,platform:e.platform,reply:"0"}}))});
    }
    if(url.pathname==="/api/live/session")return json({sessionId:"fixture",model:"gpt-live-1.2",sdp:"v=0",startupSeeded:true,engines:null});
    if(url.pathname==="/api/live/action")return json({mobileIdentified:"name",foundInApp:true,matchCount:1,matches:[{id:101,name:"Ficha Ficticia"}]});
    if(url.pathname==="/api/live/usage")return json({appEstimate:{sessions:0,finalized:0,seconds:0,activeSeconds:0,standbySeconds:0,amountUsd:0}});
    return json({});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{
    // El interceptor no expone los cuerpos Blob; se entregan los mismos bytes.
    const send=window.fetch.bind(window);window.fetch=async(url,init)=>send(url,init?.body instanceof Blob?{...init,body:await init.body.arrayBuffer()}:init);
    const graph=()=>{if(window.testMic)return testMic;const ctx=new AudioContext();void ctx.resume();
      const osc=ctx.createOscillator(),gain=ctx.createGain(),mic=ctx.createMediaStreamDestination(),remote=ctx.createMediaStreamDestination();
      gain.gain.value=0;osc.connect(gain);gain.connect(mic);osc.start();window.voiceGain=gain;window.testRemote=remote.stream;return window.testMic=mic.stream;};
    document.addEventListener("click",graph,{once:true,capture:true});
    Object.defineProperty(navigator.mediaDevices??Object.defineProperty(navigator,"mediaDevices",{value:new EventTarget(),configurable:true}).mediaDevices,"getUserMedia",{value:async()=>graph(),configurable:true});
    window.RTCPeerConnection=class extends EventTarget{iceGatheringState="complete";addTransceiver(){return {sender:{track:null,async replaceTrack(t){this.track=t;}}};}close(){}
      createOffer(){return {sdp:"v=0"};}setLocalDescription(d){this.localDescription=d;}
      createDataChannel(){const c=window.mock=new EventTarget();c.readyState="open";c.close=()=>{};c.emit=m=>c.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(m)}));
        c.send=s=>{const e=JSON.parse(s);if(e.type==="session.update")setTimeout(()=>c.emit({type:"session.updated",client_event_id:e.event_id}),50);if(e.item?.type==="function_call_output")window.receipt=e.item.output;};return c;}
      setRemoteDescription(){this.ontrack?.({streams:[testRemote],track:testRemote.getAudioTracks()[0]});mock.dispatchEvent(new Event("open"));mock.emit({type:"session.started"});window.live=true;}};
  });
  if(process.env.PANEL_CSS)await page.addStyleTag({content:readFileSync(process.env.PANEL_CSS,"utf8")});
  await page.addScriptTag({content:app.text});
  await page.evaluate(ready=>showPanel(ready),name==="PC");await page.waitForTimeout(400);
  await page.locator('[aria-label="Iniciar Niza, asistente de voz"],[aria-label="Hablar con Niza"]').first().click();
  await page.waitForFunction(()=>window.live);
  if(name!=="PC"){
    assert.equal(arms,0,"no se consulta sin rol");
    await page.evaluate(()=>showPanel(true));
  }
  const mark=page.getByText("Grabando tus órdenes").first();
  if(allowed){await mark.waitFor();if(shots)await page.screenshot({path:shots+"/aviso-"+name+".png"});}
  else {await page.waitForTimeout(2000);assert.equal(await mark.count(),0);}
  await page.waitForTimeout(500);
  await page.evaluate(()=>{voiceGain.gain.value=.15;});await page.waitForTimeout(1000);
  await page.evaluate(()=>{voiceGain.gain.value=0;
    mock.emit({type:"session.input_transcript.delta",delta:"Busca a Ficha Ficticia",event_id:"e1",start_ms:150,end_ms:900});
    mock.emit({type:"response.event",event:{type:"response.created",response:{id:"r1"}}});
    mock.emit({type:"response.event",event:{type:"response.output_item.done",response_id:"r1",item:{type:"function_call",name:"find_patient",arguments:'{"fullName":"Ficha Ficticia"}',call_id:"c1"}}});});
  await page.waitForFunction(()=>window.receipt);
  // Espera el acuse tras la ventana de agrupación de ocho segundos.
  for(let i=0;i<(allowed?150:90)&&!stored.length;i++)await page.waitForTimeout(100);
  assert.equal(arms,1,"permiso único aunque el rol llegue con el canal abierto");
  assert.equal(stored.length,allowed?1:0,name+": grabaciones");
  assert.equal(await page.evaluate(()=>!!window.receipt),true);
  if(allowed){
    assert.equal(attempts,name==="Android"?2:1);
    assert.equal(stored[0].info.event.tool,"find_patient");assert.equal(stored[0].info.live,"Busca a Ficha Ficticia");
    await page.getByText("Detener en esta sesión").first().click();
    assert.equal(await mark.count(),0,"el aviso desaparece al detener");
  }
  await page.evaluate(()=>showCenter());
  const box=page.getByTestId("niza-voice-library");await box.getByRole("button",{name:"Actualizar"}).waitFor();
  if(!allowed){
    const start=box.getByRole("button",{name:"Grabar mis sesiones"});assert.ok(await start.isDisabled());
    if(shots)await page.screenshot({path:shots+"/activar-"+name+".png"});
    await box.getByRole("checkbox").check();await start.click();await box.getByText("Grabación activada").first().waitFor();
  }else{
    const row=box.locator("details.record > summary").first(),held=()=>page.evaluate(async()=>(await navigator.locks.query()).held.some(l=>l.name==="speakdent-niza-voice"&&l.mode==="exclusive"));
    await row.click();await box.getByText("No se pudo abrir la grabación.").waitFor();
    assert.equal(await held(),false,"si no abre, Niza puede volver a iniciar");
    await row.click();await row.click();await box.locator("details.record[open] p").filter({hasText:stored[0].info.live}).first().waitFor();
    await box.locator("audio").first().evaluate(async el=>{
      el.muted=true;await el.play();
      if(!(el.duration>0.1))throw Error("Audio sin duración");
      el.pause();
    });
    await box.getByText("Operaciones de esta grabación").waitFor();
    await box.getByText(new RegExp(stored[0].info.event.id.slice(0,8))).waitFor();
    assert.equal(await held(),true,"mientras se escucha, Niza no inicia");
    await box.locator("details select").first().selectOption("find_patient");await box.getByRole("button",{name:"Usar como ejemplo"}).click();
    await box.getByRole("button",{name:"Simular ahora"}).click();await box.getByText("Última simulación").waitFor();
    await box.getByText("Ver desarrollador 2").click();
    await box.getByText(/Solo lectura/).waitFor();
    const date=box.locator('input[type=date]');
    await date.fill("2000-01-01");assert.equal(await row.count(),0);
    await date.fill("");
    const result=box.getByLabel("Resultado",{exact:true});
    await result.selectOption("blocked");assert.equal(await row.count(),0);
    await result.selectOption(stored[0].info.event.result);
    await row.click();await box.locator("details.record[open] p").filter({hasText:stored[0].info.live}).first().waitFor();
    assert.equal(await box.getByRole("button",{name:/Eliminar|Dejar de grabar|Simular ahora/}).count(),0);
    if(shots)await box.screenshot({path:shots+"/grabaciones-"+name+".png"});
    await page.evaluate(flow=>window.showFlow(flow),stored[0].info.event.flow);
    const evidence=page.getByRole("region",{name:"Voz del recorrido"});
    await evidence.locator("summary").first().click();
    await evidence.locator("audio").first().waitFor();
    assert.equal(await evidence.getByRole("button",{name:/Eliminar|Simular ahora|Usar como ejemplo/}).count(),0);
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"sin desplazamiento lateral");
  assert.deepEqual(errors,[]);await page.close();
  console.log("OK",name,allowed?"con permiso: guardó la orden":"sin permiso: no guardó nada");
}
try{for(const profile of process.env.PROFILE?[process.env.PROFILE]:Object.keys(devices))await Promise.all([run(profile,true),run(profile,false)]);}finally{await browser.close();}
