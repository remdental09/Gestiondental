// Chat escrito real del panel, servidor simulado. 29-dic-2026, 22:01: dos bloqueos el mismo día, nombrados por su motivo.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)} floating screen={{section:'Agenda',tab:'',patient:null,patientId:null}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-29T23:37:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const day="2099-01-01",asks="Aparecen dos bloqueos ese día. ¿Quieres que quite el de «Año Nuevo» y deje el de «feliz año nuevo»?";
const row=(id,reason)=>({id,day,start:"08:00",end:"20:00",reason,repeat:"none",boxName:"Profesional: Prueba Ficticia",professionalId:31,revision:"rev"+id});
const cases=process.env.PAUSE_ONLY?[["Quita el de feliz año nuevo",42]]:[["Quita el de año nuevo y deja el de feliz año nuevo",41],["Sí",41],["el de feliz año nuevo",42],["Quita el de feliz año nuevo",42],["No",0],["No quites el de año nuevo",0],
 ["Quita el de año nuevo, no, el de feliz año nuevo",0],["Quita los dos",0]].filter(c=>!process.env.CASE||c[0]===process.env.CASE);
const profiles=[["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]].filter(p=>!process.env.PROFILE||p[0]===process.env.PROFILE);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
let failures=0;
const one=async(profile,userAgent,text,target)=>{
 const mobile=profile!=="PC",page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:process.env.CAPTURE?2:1});
 page.setDefaultTimeout(15000);
 const errors=[],writes=[],plans=[];let result;page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname,body=req.postData()?.startsWith("{")?req.postDataJSON():{};
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/niza/chat/history"){
    const conversation={id:"mock",title:"Bloqueo del 1 de enero",created_at:"2026-12-30T01:00:00.000Z",updated_at:"2026-12-30T01:02:00.000Z"};
    return route.fulfill({json:req.method()==="POST"?{ok:true,conversation}:new URL(req.url()).searchParams.get("id")?{conversation,rows:[],next:null}:{rows:[conversation],next:null}});
   }
   if(path==="/api/niza/chat"){
    const last=body.input.at(-1);
    if(last.type==="function_call_output")result=JSON.parse(last.output);
    const next=plans.shift();
    const output=next?.call?[{type:"function_call",call_id:"c"+Math.random(),name:next.call,arguments:JSON.stringify(next.args)}]:
     [{type:"message",role:"assistant",content:[{type:"output_text",text:next.say}]}];
    return route.fulfill({json:{output}});
   }
   if(path==="/api/live/action"&&body.name==="list_agenda_blocks")return route.fulfill({json:{total:2,blocks:[row(41,"Año Nuevo"),row(42,"feliz año nuevo")]}});
   if(path==="/api/live/action"&&body.name==="remove_agenda_block"){writes.push(body.args);return route.fulfill({json:{removed:true,saved:true,verified:true,blockId:body.args.blockId}});}
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  if(process.env.PANEL_CSS)await page.addStyleTag({content:readFileSync(process.env.PANEL_CSS,"utf8")});
  await page.addScriptTag({content:app.text});
  await page.getByText("Escribir a Niza",{exact:true}).first().click();
  const say=async(words,done)=>{
   await page.locator('[data-testid="niza-chat"] textarea').fill(words);
   await page.getByTestId("niza-chat-send").click();
   await page.getByTestId("niza-chat-history").getByText(done).waitFor();
   await page.waitForTimeout(250);
  };
  if(process.env.PAUSE_ONLY){
    plans.push({say:"Pausa recibida"});
    await say("Detente","Pausa recibida");
  }
  plans.push({call:"list_agenda_blocks",args:{from:day,to:day}},{say:asks});
  await say(process.env.PAUSE_ONLY?"El 1 de enero de 2099":"¿Puedes editar el bloqueo del 1 de enero de 2099?",asks);
  // Niza elige el bloqueo; SpeakDent decide si coincide con lo escrito.
  plans.push({call:"remove_agenda_block",args:{day,removeScope:"single",blockId:target||41}},{say:"Listo, recibido"});
  await say(text,"Listo, recibido");
  assert.deepEqual(writes.map(w=>w.blockId),target?[target]:[],JSON.stringify(result));
  if(target)assert.equal(result.verified,true,JSON.stringify(result));
  assert.equal(await page.getByTestId("niza-chat-history").locator("time").count(),process.env.PAUSE_ONLY?6:4,"fecha y hora en cada mensaje");
  assert.match(await page.locator('[data-testid="niza-chat"] select option').last().innerText(),/^\d{1,2} [a-z]+ \d{4}, \d\d:\d\d · /);
  assert.deepEqual(errors,[]);
  if(process.env.CAPTURE)await page.screenshot({path:process.env.CAPTURE+"/chat-"+profile+".png"});
  console.log("OK",profile,text,target||"sin cambios");
 }catch(e){failures++;console.log("FALLA",profile,text,String(e.message).slice(0,500));}
 finally{await page.close();}
};
try{for(const [profile,ua] of profiles)for(let i=0;i<cases.length;i+=4)await Promise.all(cases.slice(i,i+4).map(c=>one(profile,ua,...c)));}
finally{await browser.close();}
if(failures){console.log("Fallas:",failures);process.exit(1);}
