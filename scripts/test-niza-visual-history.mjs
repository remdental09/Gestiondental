// PC aislado. R2 y cuenta locales, D1 sobre SQLite, dos imágenes de un lienzo sin pacientes.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
const root=process.env.NIZA_BROWSER_MODULES||process.cwd(),require=createRequire(resolve(root,"package.json"));
const {chromium}=require("playwright"),{build}=require("esbuild");
const sql=new DatabaseSync(":memory:");
sql.exec(readFileSync("drizzle/0083_niza_operations.sql","utf8"));
const data=new Map();
const user={email:"test@example.invalid",userId:"workspace",personal:"dev1"};
globalThis.visualTest={user,env:{NIZA_INCIDENT_SECRET:crypto.randomUUID(),DEVELOPER_EMAILS:user.email,
  DB:{prepare(q){return {bind(...values){return {first:()=>sql.prepare(q).get(...values)}}}}},
  BUCKET:{
    put(k,v){if(data.has(k))return null;data.set(k,v);return {};},
    get(k){const v=data.get(k);return v&&{arrayBuffer:()=>v.slice().buffer};},
    list({prefix}){return {objects:[...data.keys()].filter(k=>k.startsWith(prefix)).sort().map(key=>({key}))};},
    delete(k){for(const key of [k].flat())data.delete(key);}
  }
}};
const {outputFiles:[server]}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {POST} from "./app/api/live/visual-incidents/route.ts";
  export {bindings,upsert} from "./app/niza-operations-db.ts";
`},bundle:true,platform:"node",format:"esm",write:false,plugins:[{name:"local",setup(b){
  b.onResolve({filter:/^(cloudflare:workers|@\/app\/chatgpt-auth)$/},()=>({path:"test",namespace:"local"}));
  b.onLoad({filter:/.*/,namespace:"local"},()=>({contents:`
    export const {env,user}=globalThis.visualTest;
    export const getChatGPTUser=async()=>user, personalIdOf=u=>u.personal, managesSpace=()=>true;
  `}));
}}]});
const {POST,bindings,upsert}=await import("data:text/javascript;base64,"+Buffer.from(server.text).toString("base64"));
const {outputFiles:[client]}=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
  import {NizaRescueControl} from "./components/niza-rescue-control";
  import {createRoot} from "react-dom/client";
  import {NizaVisualIncidents} from "./components/niza-visual-incidents";
  import {VisualBackup} from "./lib/niza-visual-backup";
  import {ClinicalMonitor,ReportQueue} from "./lib/niza-operation-client";
  import {VisualRescue,reserveRescue} from "./lib/live-visual-rescue";
  createRoot(document.querySelector("#root")).render(<NizaVisualIncidents onFlow={f=>window.flow=f}/>);
  Object.assign(window,{NizaRescueControl,createRoot,renderShift:(root,props)=>root.render(<NizaRescueControl {...props}/>),VisualBackup,ClinicalMonitor,ReportQueue,VisualRescue,reserveRescue});
`},nodePaths:[resolve(root,"node_modules")],bundle:true,platform:"browser",jsx:"automatic",write:false});
const origin="https://speakdent.cl";
const call=(action,body,grant="")=>POST(new Request(origin+"/api/live/visual-incidents?action="+action,{method:"POST",headers:{origin,"content-type":"application/json","x-niza-grant":grant},body:JSON.stringify(body)}));
const {scope}=await (await call("list",{})).json();
const tick=Date.now();
const legacy=await (await call("arm",{scope,consent:true},"day.invalid")).json();
assert.ok(legacy.until>=tick+1800000&&legacy.until<=Date.now()+1800000);
assert.equal((await call("shift",{scope})).status,403);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try{
 const page=await browser.newPage({viewport:{width:1320,height:890}});
 page.setDefaultTimeout(7000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(req.isNavigationRequest())return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8"><main><button>Imaginología</button></main><div id="root"></div>'});
   if(url.pathname==="/api/live/operations"){
     const receipts=req.postDataJSON().map(e=>{sql.prepare(upsert).run(...bindings(e));return {id:e.id,result:e.result};});
     return route.fulfill({json:{receipts}});
   }
   if(url.pathname!=="/api/live/visual-incidents")return route.abort();
   const res=await call(url.searchParams.get("action"),req.postDataJSON(),req.headers()["x-niza-grant"]);
   return route.fulfill({status:res.status,contentType:"application/json",body:await res.text()});
 });
 await page.goto(origin);await page.addScriptTag({content:client.text});
 // Edge o Chromium real, selector de pestaña simulado. Un único clic antes de la llamada.
 await page.evaluate(scope=>{
   const host=document.createElement("div");document.body.prepend(host);
   const root=window.createRoot(host);
   const props={developer:true,until:0,message:"",state:"off",floating:false,finish:()=>{}};
   const paint=()=>window.renderShift(root,props);
   const rescue=props.rescue=new VisualRescue(state=>{props.state=state;paint();});
   const backup=rescue.backup=new VisualBackup((message,until)=>{Object.assign(props,{message,until});paint();});
   backup.connect(scope,()=>({}));
   let handle;
   window.picks=0;
   navigator.mediaDevices.setCaptureHandleConfig=o=>{handle=o.handle;};
   navigator.mediaDevices.getDisplayMedia=async()=>{
     if(window.cancelPick){window.cancelPick=false;throw new DOMException("Cancel","NotAllowedError");}
     window.picks++;
     const stream=document.createElement("canvas").captureStream(3);
     const t=window.dayTrack=stream.getVideoTracks()[0];
     t.getSettings=()=>({displaySurface:"browser"});
     t.getCaptureHandle=()=>({handle,origin:location.origin});
     return stream;
   };
   window.shift={root,rescue,backup,props,paint};
   paint();
 },scope);
 const activate=page.getByRole("button",{name:"Activar rescate visual con respaldo"});
 await page.evaluate(()=>window.cancelPick=true);
 await activate.click();
 await page.getByText(/Activación incompleta/).waitFor();
 assert.equal(await page.evaluate(()=>shift.backup.authorized()),false);
 await activate.click();
 await page.getByText(/Respaldo activo hasta medianoche/).waitFor();
 assert.equal(await page.evaluate(()=>{
   const {rescue,backup,props}=window.shift;
   const peer={addTransceiver:()=>({currentDirection:"sendonly",sender:{}})};
   const capabilities=RTCRtpSender.getCapabilities;
   RTCRtpSender.getCapabilities=()=>({codecs:[{mimeType:"video/H264"}]});
   reserveRescue(peer,false,true);RTCRtpSender.getCapabilities=capabilities;
   for(let i=0;i<2;i++){
     rescue.connect(peer,"gpt-live-1.2",()=>{},true);
     if(props.state!=="armed"||!backup.authorized())return false;
     rescue.endCall();
     if(props.state!=="standby"||dayTrack.enabled||!backup.authorized())return false;
   }
   return window.picks===1;
 }),true);
 // La franja flotante conserva el permiso al minimizar y vuelve a mostrar una transmisión.
 await page.evaluate(()=>{shift.props.floating=true;shift.paint();});
 const compact=page.getByRole("button",{name:/Mostrar rescate visual.*Respaldo activo/});
 await compact.click();
 await page.getByRole("button",{name:"Minimizar rescate visual"}).click();
 await compact.waitFor();
 assert.ok(await page.evaluate(()=>shift.backup.authorized()&&dayTrack.readyState==="live"&&window.picks===1));
 await page.evaluate(()=>{shift.props.state="sharing";shift.paint();});
 await page.getByText(/Enviando video/).waitFor();
 assert.equal(await compact.count(),0);
 assert.equal(await page.getByRole("button",{name:"Minimizar rescate visual"}).count(),0);
 await page.evaluate(()=>{shift.props.state="standby";shift.paint();});
 await compact.click();
 await page.evaluate(()=>{shift.props.floating=false;shift.paint();});
 await page.getByRole("button",{name:"Detener rescate y respaldo"}).click();
 await page.getByText("Respaldo desactivado").waitFor();
 assert.ok(await page.evaluate(()=>!shift.backup.authorized()&&dayTrack.readyState==="ended"));
 await activate.click();
 await page.getByText(/Respaldo activo hasta medianoche/).waitFor();
 await page.evaluate(()=>dayTrack.dispatchEvent(new Event("ended")));
 await page.getByText("Respaldo desactivado").waitFor();
 await page.evaluate(()=>{shift.rescue.close();shift.backup.close();shift.root.unmount();});
 console.log("Jornada OK · un clic, dos llamadas, estado visible y revocación por botón o navegador");
 const notice=await page.evaluate(async scope=>{
   const pause=ms=>new Promise(r=>setTimeout(r,ms));
   const notes=[];
   const backup=window.backup=new VisualBackup(m=>notes.push(m));
   backup.connect(scope,()=>({section:"Inicio",tab:""}));
   const canvas=document.createElement("canvas");canvas.width=640;canvas.height=300;
   const ctx=canvas.getContext("2d");
   let color="navy";
   const paint=()=>{ctx.fillStyle=color;ctx.fillRect(0,0,640,300);ctx.fillStyle="white";ctx.font="30px sans-serif";ctx.fillText("Imaginología",30,100);};
   paint();const clock=setInterval(paint,60);
   const track=canvas.captureStream(12).getVideoTracks()[0];
   const tool="find_ui_element",args={query:"visor radiográfico",kind:"control"};
   if(backup.start(track,tool,args,()=>true))throw Error("Sin permiso");
   await backup.arm();
   const q=new ReportQueue(async batch=>(await (await fetch("/api/live/operations",{method:"POST",body:JSON.stringify(batch)})).json()).receipts);
   const monitor=new ClinicalMonitor(e=>q.push(e));
   const rescue=new VisualRescue(()=>{});rescue.backup=backup;
   // Simular exclusivamente el adaptador de video y sus estadísticas.
   const bridge=new EventTarget();window.chrome??={};window.chrome.webview=bridge;window.speakDentDesktop=1;
   bridge.postMessage=msg=>{
     const send=data=>bridge.dispatchEvent(new MessageEvent("message",{data}));
     if(msg==="niza.status")send({nizaEnabled:true});
     if(msg.startsWith("niza.start:"))window.emit=setInterval(()=>send({id:msg.slice(11),jpeg:canvas.toDataURL("image/jpeg").split(",")[1]}),90);
     if(msg.startsWith("niza.end:"))clearInterval(window.emit);
   };
   let count=0,fail="";
   const peer={addTransceiver:()=>({currentDirection:"sendonly",sender:{replaceTrack:async t=>{if(t&&fail==="attach")throw Error("offline");},getStats:async()=>new Map([[1,{type:"outbound-rtp",kind:"video",framesSent:fail?count:++count}]])}})};
   const native=RTCRtpSender.getCapabilities;
   RTCRtpSender.getCapabilities=()=>({codecs:[{mimeType:"video/H264"}]});
   reserveRescue(peer,false,true);RTCRtpSender.getCapabilities=native;
   rescue.connect(peer,"gpt-live-1.2",()=>{},true);
   const report=reason=>{const m=monitor.begin("stall_find_ui_element","hands",performance.now(),()=>[]);m.startStall(reason);return m;};
   const scroll=reason=>{const m=monitor.begin("stall_scroll_to_element","hands",performance.now(),()=>[]);m.startStall(reason);return m;};
   await rescue.outcome("scroll_to_element",JSON.stringify({done:false,inView:false,moved:false}),3,()=>true,scroll,args);
   color="maroon";await pause(600);
   rescue.stop();
   for(let i=0;i<45&&!notes.some(m=>m.includes("guardados"));i++)await pause(100);
   await rescue.outcome(tool,JSON.stringify({done:true,total:0}),4,()=>true,report,args);
   color="green";await pause(340);
   await rescue.outcome("click",JSON.stringify({done:true,pressed:true}),4,()=>true,report,{label:"Imaginología"});
   for(let i=0;i<45&&notes.filter(m=>m.includes("guardados")).length<2;i++)await pause(100);
   for(const [i,mode] of ["stalled","attach"].entries()){
     fail=mode;
     const outcome=await rescue.outcome(tool,JSON.stringify({done:true,total:0}),5+i,()=>true,report,args);
     if(JSON.parse(outcome).visualRescue)throw Error("Falso envío");
     for(let j=0;j<45&&notes.filter(m=>m.includes("guardad")).length<3+i;j++)await pause(100);
   }
   // Pestaña lenta: el primer fotograma llega después de un fallo inmediato de WebRTC.
   const tab=document.createElement("canvas");
   const delayed=tab.captureStream(0).getVideoTracks()[0];
   const waiting=backup.start(delayed,tool,args,()=>true);
   setTimeout(()=>{tab.getContext("2d").fillRect(0,0,200,90);delayed.requestFrame();},440);
   await waiting.first();
   backup.revoke();
   if(delayed.readyState!=="ended")throw Error("Pista local activa tras revocar");
   clearInterval(clock);track.stop();rescue.close();
   return notes;
 },scope);
 console.log(notice);assert.ok(notice.some(m=>m.includes("guardados")));
 assert.equal(data.size,4);
 const [attach,stalled,e,observed]=(await (await call("list",{})).json()).entries;
 await page.locator("summary").click();
 await page.getByText(/Falló el envío de video/).first().waitFor();
 assert.equal(await page.getByText(/Falló el envío de video/).count(),2);
 await page.locator("summary").click();
 for(const entry of [attach,stalled]){
   const body={...entry,scope};
   const {pair}=await (await call("open",body)).json();
   assert.ok(pair.before&&pair.event.points.some(p=>p.stage==="video_frames"&&p.code==="failed"));
   assert.ok((await call("teach",{...body,alias:"visor radiográfico",mark:{label:"Imaginología",frame:"before",x:.22,y:.32}})).ok);
   assert.ok((await call("delete",body)).ok);
 }
 const observation={...observed,scope};
 const {pair:observedPair}=await (await call("open",observation)).json();
 assert.ok(observedPair.after);assert.notEqual(observedPair.before,observedPair.after);
 assert.equal(observedPair.next,undefined);assert.equal(observedPair.event.result,"unresolved");
 const taught=await call("teach",{...observation,alias:"visor radiográfico",mark:{label:"Imaginología",frame:"after",x:.22,y:.32}});
 assert.equal((await taught.json()).lesson.tool,"find_ui_element");
 const lookup=()=>page.evaluate(async()=>{await window.backup.refresh();return window.backup.lookup("find_ui_element",{query:"visor radiográfico",kind:"control"})?.label;});
 assert.equal(await lookup(),"Imaginología");
 assert.ok((await call("delete",observation)).ok);assert.equal(await lookup(),undefined);
 const item={...e,scope};
 const {pair}=await (await call("open",item)).json();
 assert.notEqual(pair.before,pair.after);assert.equal(pair.next,"click");assert.equal(pair.effect,true);
 assert.equal((await call("store",{scope,pair})).status,403);
 user.personal="dev2";assert.equal((await call("open",item)).status,403);
 assert.equal((await (await call("list",{})).json()).entries.length,0);
 user.personal="dev1";user.email="other@example.invalid";assert.equal((await call("list",{})).status,403);user.email="test@example.invalid";
 await page.locator("summary").click();await page.getByText("Revisar capturas").click();
 await page.locator("img").last().waitFor();assert.equal(await page.locator("img").count(),2);
 await page.getByText("Enseñar a Niza").click();
 await page.getByRole("button",{name:"Imagen inicial"}).click({position:{x:80,y:80}});
 await page.getByLabel("Etiqueta exacta del control").fill("Imaginología");
 await page.getByText("Guardar enseñanza").click();
 await page.getByText("Retirar enseñanza").waitFor();
 assert.equal(await lookup(),"Imaginología");
 for(const v of data.values())assert.doesNotMatch(new TextDecoder().decode(v),/Imaginología|radiográfico|image\/jpeg/);
 await page.getByText("Retirar enseñanza").click();await page.getByText("Enseñar a Niza").waitFor();assert.equal(await lookup(),undefined);
 page.on("dialog",d=>d.accept());await page.getByText("Eliminar rescate").click();
 await page.getByText("Aún no tienes",{exact:false}).waitFor();
 assert.equal(data.size,0);assert.deepEqual(errors,[]);
 console.log("OK: dos fotogramas distintos, acceso personal, enseñanza aplicada, retirada y borrado");
}finally{await browser.close();sql.close();}
