// Hablarle al chat escrito: panel real, micrófono simulado de Chromium y servidor simulado. 30-dic-2026.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)} floating screen={{section:'Agenda',tab:'',patient:null,patientId:null}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-30T19:00:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const profiles=[["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]];
const spoken="Muéstrame las citas de mañana.";
const box=p=>p.locator('[data-testid="niza-chat"] textarea');
const id=(p,name)=>p.getByTestId("niza-chat-voice"+(name?"-"+name:""));
const record=async p=>{await id(p,"start").click();await id(p,"send").waitFor();await p.waitForTimeout(700);};
const cases={
 "enviar":async(p,s)=>{
  await record(p);
  if(s.live)await id(p).getByText("Muéstrame las citas").waitFor();
  if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE+"/grabando-"+s.profile+".png"});
  await id(p,"send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  const note=p.getByTestId("niza-chat-note");
  const listen=async()=>{await note.getByRole("button",{name:"Escuchar nota de voz"}).click();
   await p.waitForFunction(()=>document.querySelector('[data-testid="niza-chat-note"] audio').currentTime>0.2);
   assert.equal(await note.getByRole("alert").count(),0);await note.getByRole("button",{name:"Escuchar nota de voz"}).waitFor();};
  await listen();assert.equal(s.notes.length,1);assert.ok(s.notes[0].bytes.length>500);
  // Al volver a abrir el chat, la nota sale del servidor.
  await p.getByRole("button",{name:/Cerrar chat escrito/}).click();await p.getByText("Escribir a Niza",{exact:true}).first().click();
  await p.locator('[data-testid="niza-chat-note"] audio[src^="/api/niza/chat/audio"]').waitFor({state:"attached"});await listen();
  if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE+"/enviado-"+s.profile+".png"});
  assert.deepEqual(s.sent,[spoken]);assert.equal(s.audios,1);assert.equal(await box(p).inputValue(),"");
 },
 "revisar agrega a lo escrito y no envía":async(p,s)=>{
  await box(p).fill("Hola Niza.");await record(p);await id(p,"review").click();await box(p).waitFor();
  assert.equal(await box(p).inputValue(),"Hola Niza. "+spoken);
  await p.waitForTimeout(300);assert.deepEqual(s.sent,[]);
  if(process.env.CAPTURE)await p.screenshot({path:process.env.CAPTURE+"/revisar-"+s.profile+".png"});
  await p.getByTestId("niza-chat-send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  assert.deepEqual(s.sent,["Hola Niza. "+spoken]);assert.equal(await p.getByTestId("niza-chat-note").count(),0);assert.equal(s.notes.length,0);
 },
 "cancelar conserva lo escrito":async(p,s)=>{
  await box(p).fill("Borrador");await record(p);await id(p,"cancel").click();
  assert.equal(await box(p).inputValue(),"Borrador");await p.waitForTimeout(400);
  assert.equal(s.audios,0);assert.deepEqual(s.sent,[]);
 },
 "si falla se reintenta el mismo audio sin enviarlo solo":async(p,s)=>{
  s.fail=true;await record(p);await id(p,"send").click();
  await id(p).getByRole("alert").getByText("Falla simulada").waitFor();assert.deepEqual(s.sent,[]);
  s.fail=false;await id(p).getByRole("button",{name:"Reintentar"}).click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  assert.equal(s.audios,2);assert.deepEqual(s.sent,[spoken]);
 },
 "si se corrige lo escrito antes de reintentar, no se pisa ni se envía":async(p,s)=>{
  await box(p).fill("Viejo");s.fail=true;await record(p);await id(p,"send").click();
  await id(p).getByRole("alert").getByText("Falla simulada").waitFor();await box(p).fill("Corregido");
  s.fail=false;await id(p).getByRole("button",{name:"Reintentar"}).click();
  await p.waitForFunction(()=>document.querySelector('[data-testid="niza-chat"] textarea')?.value.includes("citas"));
  await p.waitForTimeout(300);assert.equal(await box(p).inputValue(),"Corregido "+spoken);assert.deepEqual(s.sent,[]);
 },
 "texto demasiado largo queda en la caja":async(p,s)=>{
  s.text="a ".repeat(2100).trim();await record(p);await id(p,"send").click();await box(p).waitFor();
  assert.equal((await box(p).inputValue()).length,4199);assert.equal(await p.getByTestId("niza-chat-send").isDisabled(),true);
  await box(p).press("Enter");await p.waitForTimeout(300);assert.equal((await box(p).inputValue()).length,4199);assert.deepEqual(s.sent,[]);
 },
 "si el audio no se guarda, el mensaje llega igual y se avisa":async(p,s)=>{
  s.failNote=true;await record(p);await id(p,"send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  await p.getByTestId("niza-chat-note").getByText("el audio no quedó guardado").waitFor();assert.deepEqual(s.sent,[spoken]);
 },
 "se corta la conexión: aparece la respuesta guardada, una sola vez":async(p,s)=>{
  s.cut="complete";await record(p);await id(p,"send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta guardada").waitFor();
  assert.equal(await p.getByText("No se pudo completar").count(),0);assert.deepEqual(s.sent,[spoken]);
  s.cut=null;await box(p).fill("Sigue");await p.getByTestId("niza-chat-send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();assert.deepEqual(s.sent,[spoken,"Sigue"]);
 },
 "tras una falla real, el siguiente mensaje hablado sale sin reabrir el chat":async(p,s)=>{
  s.cut="interrupted";await box(p).fill("Primero");await p.getByTestId("niza-chat-send").click();
  await p.getByTestId("niza-chat-history").getByText("No se pudo completar").waitFor();
  s.cut=null;await record(p);await id(p,"send").click();
  await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  assert.deepEqual(s.sent,["Primero",spoken]);assert.equal(await p.getByTestId("niza-chat-note").count(),1);assert.equal(s.notes.length,1);
 },
 "ocupada: el mensaje hablado espera en la caja":async(p,s)=>{
  let free;s.hold=new Promise(done=>{free=done;});
  await box(p).fill("Primero");await p.getByTestId("niza-chat-send").click();await p.getByText("Niza está trabajando…").waitFor();
  await record(p);await id(p,"send").click();await p.getByText(/Niza sigue trabajando\. Tu mensaje/).first().waitFor();
  assert.equal(await box(p).inputValue(),spoken);assert.deepEqual(s.sent,["Primero"]);
  free();await p.getByTestId("niza-chat-history").getByText("Respuesta recibida").waitFor();
  await p.waitForTimeout(300);assert.deepEqual(s.sent,["Primero"]);
 },
 "cambiar de conversación descarta la grabación":async(p,s)=>{
  await record(p);await p.getByRole("button",{name:"Nuevo"}).click();await box(p).waitFor();await p.waitForTimeout(500);
  assert.equal(s.audios,0);assert.equal(await box(p).inputValue(),"");assert.deepEqual(s.sent,[]);
 },
};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"]});
let failures=0;
const one=async(profile,userAgent,name,run)=>{
 const mobile=profile!=="PC",page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:process.env.CAPTURE?2:1});
 page.setDefaultTimeout(15000);
 const errors=[],s={profile,sent:[],notes:[],audios:0,text:spoken,fail:false,hold:null,live:name==="enviar"};page.on("pageerror",e=>errors.push(e.message));
 try{
  // Solo se imita la llamada de la vista en vivo; el audio y la grabación son los del navegador.
  if(s.live)await page.addInitScript(()=>{window.RTCPeerConnection=class{
   addTrack(){} close(){} async createOffer(){return{type:"offer",sdp:"x"};} async setLocalDescription(){}
   createDataChannel(){return this.channel={readyState:"connecting",send(){}};}
   async setRemoteDescription(){this.channel.readyState="open";this.channel.onopen();this.channel.onmessage({data:JSON.stringify({type:"conversation.item.input_audio_transcription.delta",item_id:"a",delta:"Muéstrame las citas"})});}
  };});
  let chats=0;const chat=n=>({id:"mock"+n,title:"Conversación "+n,created_at:"2026-12-30T19:00:00.000Z",updated_at:"2026-12-30T19:02:00.000Z"});
  await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname;
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/niza/chat/history"){
    if(req.method()==="POST"){s.turn=req.postDataJSON().turnId??s.turn;return route.fulfill({json:{ok:true,conversation:chat(++chats)}});}
    const wanted=url.searchParams.get("id");
    if(s.cut&&wanted&&s.turn)return route.fulfill({json:{conversation:chat(0),next:null,rows:[{seq:1,turn_id:s.turn,user_text:s.sent[0],assistant_text:s.cut==="complete"?"Respuesta guardada":null,status:s.cut,created_at:"2026-12-30T19:05:00.000Z",completed_at:"2026-12-30T19:05:03.000Z"}]}});
    return route.fulfill({json:wanted?{conversation:chat(wanted.slice(4)),next:null,rows:s.notes.map((n,i)=>({seq:i+1,turn_id:n.turn,user_text:s.sent[i],assistant_text:"Respuesta recibida",status:"complete",
     created_at:"2026-12-30T19:05:00.000Z",completed_at:"2026-12-30T19:05:03.000Z",audio:{src:"/api/niza/chat/audio?id="+wanted+"&turn="+n.turn,ms:n.ms}}))}:{rows:[chat(0)],next:null}});
   }
   if(path==="/api/niza/chat/audio"){
    const turn=url.searchParams.get("turn");
    if(req.method()==="GET"){const n=s.notes.find(x=>x.turn===turn);return route.fulfill({contentType:n.type,body:n.bytes});}
    if(s.failNote)return route.fulfill({status:503,json:{}});
    s.notes.push({turn,ms:Number(url.searchParams.get("ms")),type:req.headers()["content-type"],bytes:req.postDataBuffer()});
    return route.fulfill({json:{ok:true}});
   }
   if(path==="/api/audio-transcription"){
    if(req.method()==="GET")return route.fulfill({json:{available:true}});
    s.audios++;assert.ok((req.postDataBuffer()?.length??0)>500,"audio vacío");
    return s.fail?route.fulfill({status:502,json:{error:"Falla simulada"}}):route.fulfill({json:{text:s.text}});
   }
   if(path==="/api/dictation/live-session")return s.live?route.fulfill({json:{value:"t"}}):route.fulfill({status:503,json:{}});
   if(url.hostname==="api.openai.com")return route.fulfill({body:"v=0",headers:{"access-control-allow-origin":"*"}});
   if(path==="/api/niza/chat"){
    const last=req.postDataJSON().input.at(-1);
    s.sent.push((Array.isArray(last.content)?last.content:[{text:last.content}]).map(c=>c.text).join(""));
    await s.hold;
    if(s.cut)return route.abort("connectionreset");
    return route.fulfill({json:{output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Respuesta recibida"}]}]}});
   }
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  if(process.env.PANEL_CSS)await page.addStyleTag({content:readFileSync(process.env.PANEL_CSS,"utf8")});
  await page.addScriptTag({content:app.text});
  await page.getByText("Escribir a Niza",{exact:true}).first().click();
  await page.waitForFunction(()=>!document.querySelector('[data-testid="niza-chat-voice-start"]')?.disabled);
  if(process.env.CAPTURE&&s.live)await page.screenshot({path:process.env.CAPTURE+"/caja-"+profile+".png"});
  await run(page,s);
  assert.deepEqual(errors,[]);
  if(process.env.PANEL_CSS)assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"desplazamiento lateral");
  console.log("OK",profile,name);
 }catch(e){failures++;console.log("FALLA",profile,name,String(e.message).slice(0,600));if(process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE+"/falla.png"});}
 finally{await page.close();}
};
try{await Promise.all(profiles.map(async([profile,ua])=>{for(const [name,run] of Object.entries(cases))await one(profile,ua,name,run);}));}
finally{await browser.close();}
if(failures){console.log("Fallas:",failures);process.exit(1);}
