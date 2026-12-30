// Recorre el chat del panel con archivo, modelo y servidor simulados, sin acceso a fichas reales.
import {createRequire} from "node:module";

import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 createRoot(document.querySelector('#app')).render(<GptLivePanel taskScope={"a".repeat(64)} floating screen={{section:'Inicio',tab:''}}
   onNewPatient={async(intake,save)=>{
     window.ingresos.push({intake,save});
     return {filled:true,created:true,patientId:71,name:intake.fields.name};
   }}
   onDocumentPatient={id=>id===71?{ok:true,patient:{id,name:"Ana Prueba",email:""}}:{ok:false,message:"Ficha incorrecta"}}/>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-29T23:37:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const profiles=[["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]].filter(p=>!process.env.PROFILE||p[0]===process.env.PROFILE);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
let failures=0;
const one=async(profile,userAgent,variant)=>{
 const mobile=profile!=="PC",page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:process.env.CAPTURE?2:1});
 page.setDefaultTimeout(15000);
 const errors=[],reads=[],plans=[],replies=[];page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname,body=req.postData()?.startsWith("{")?req.postDataJSON():{};
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/niza/chat/history"){
    const conversation={id:"mock",title:"Ingreso del adjunto",created_at:"2026-12-30T01:00:00.000Z",updated_at:"2026-12-30T01:02:00.000Z"};
    return route.fulfill({json:req.method()==="POST"?{ok:true,conversation}:new URL(req.url()).searchParams.get("id")?{conversation,rows:[],next:null}:{rows:[conversation],next:null}});
   }
   if(path==="/api/niza/document-text"){
     const text="Paciente: Ana Prueba\nRUT: 12.345.678-5\nExámenes: Ejemplo de prueba"+(variant==="ambiguo"?"\nRUN: 11.111.111-1":"");
     return route.fulfill({json:{ok:true,text,offset:0,nextOffset:null,truncated:false,version:"v1"}});
   }
   if(path==="/api/niza/chat"){
     const last=body.input.at(-1);
     if(last.type==="function_call_output")replies.push(JSON.parse(last.output));
     const next=plans.shift();
     const output=next?.call?[{type:"function_call",call_id:"c"+Math.random(),name:next.call,arguments:JSON.stringify(next.args)}]:
       [{type:"message",role:"assistant",content:[{type:"output_text",text:next?.say??"Fin"}]}];
     return route.fulfill({json:{output}});
   }
   if(path==="/api/live/action"&&body.name==="get_patient_record"){
     reads.push(body.args.patientId);
     return route.fulfill({json:{found:true,patient:{id:71,name:"Ana Prueba",rut:variant==="no coincide"?"111111111":"123456785"}}});
   }
   if(path.startsWith("/api/documentos"))errors.push("No debe guardar ni emitir");
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");
  await page.evaluate(()=>{window.ingresos=[]});
  await page.addScriptTag({content:app.text});
  await page.getByText("Escribir a Niza",{exact:true}).first().click();
  const say=async(words,done)=>{
   await page.locator('[data-testid="niza-chat"] textarea').fill(words);
   await page.getByTestId("niza-chat-send").click();
   await page.getByTestId("niza-chat-history").getByText(done).waitFor();
  };
  await page.locator('[data-testid="niza-chat"] input[type=file]').first().setInputFiles({name:"prueba.txt",mimeType:"text/plain",buffer:Buffer.from("Documento sintético")});
  plans.push({call:"read_clinical_file",args:{source:"attachment"}},{say:"Lectura terminada"});
  await say("Revisa el archivo","Lectura terminada");
  plans.push({call:"fill_new_patient_form",args:{name:"Ana Prueba",rut:"12345678-5",fromAttachment:true}},
    {call:"fill_clinical_document",args:{kind:"orden",patientId:71,examenes:"Ejemplo de prueba"}},{say:"Prueba terminada"});
  await say("Abre paciente nuevo y genera esa orden","Prueba terminada");
  const writes=await page.evaluate(()=>window.ingresos);
  assert.deepEqual(errors,[]);
  assert.equal(replies.length,3);
  assert.equal(writes.length,variant==="ambiguo"?0:1);
  assert.deepEqual(reads,variant==="ambiguo"?[]:[71]);
  if(writes.length){
   assert.equal(writes[0].intake.fields.rut,"12.345.678-5");
   assert.equal(writes[0].intake.attachmentIdentity,true);
   assert.equal(writes[0].save,true);
  }
  if(variant==="correcto"){
   assert.equal(replies[1].verified,true);
   assert.equal(replies[2].kind,"orden");
   assert.ok(replies[2].written.includes("exámenes"));
   assert.equal(replies[2].canSaveDraft,true);
  }else{
   assert.equal(replies[2].blocked,true);
   if(variant==="ambiguo")assert.equal(replies[1].needsRutClarification,true);
   else assert.equal(replies[1].verified,false);
  }
  console.log("OK",profile,variant);
 }catch(e){failures++;console.error("FALLA",profile,variant,String(e.message).slice(0,500),errors,JSON.stringify(replies).slice(0,1800));}
 finally{await page.close();}
};
try{for(const [profile,ua] of profiles)await Promise.all(["correcto","ambiguo","no coincide"].map(v=>one(profile,ua,v)));}
finally{await browser.close();}
if(failures)process.exit(1);
