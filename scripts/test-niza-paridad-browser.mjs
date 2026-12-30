// Panel y cartola reales contra respuestas locales, sin red, micrófono ni escrituras clínicas.
import {createRequire} from "node:module";

import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const {outputFiles:[app]}=await build({stdin:{contents:`
 import {GptLivePanel} from './components/gpt-live-panel';
 import {createRoot} from 'react-dom/client';
 import {PaymentVoid} from './components/payment-void';
 import {SpaceRoleContext} from './components/space-role';
 createRoot(document.querySelector('#app')).render(<SpaceRoleContext.Provider value="dentista">
 <PaymentVoid patientId={71} budgetId={8} paymentId={9}/>
 <GptLivePanel taskScope={"a".repeat(64)} floating screen={{section:'Ficha clínica',patientId:71,patientName:'Prueba',tab:'pagos'}}/>
 </SpaceRoleContext.Provider>);
`,loader:"tsx",resolveDir:process.cwd()},write:false,bundle:true,jsx:"automatic",define:{"process.env":"{}","process.env.NODE_ENV":'"production"',__BUILD_TIME__:'"2026-12-29T23:37:00Z"'},
 plugins:[{name:"wasm",setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:"test",namespace:"wasm"}));b.onLoad({filter:/.*/,namespace:"wasm"},()=>({contents:'export default ""'}))}}]});
const profiles=[["Android","Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"],["iPhone","Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"],
 ["PC","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"]].filter(p=>!process.env.PROFILE||p[0]===process.env.PROFILE);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
let failures=0;
const one=async(profile,userAgent,variant)=>{
 const mobile=profile!=="PC",page=await browser.newPage({userAgent,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:process.env.CAPTURE?2:1});
 page.setDefaultTimeout(15000);
 const errors=[],plans=[],replies=[];let writes=0;page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname,body=req.postData()?.startsWith("{")?req.postDataJSON():{};
   if(path==="/")return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><div id="app"></div>'});
   if(path==="/api/niza/chat/history"){
    const conversation={id:"mock",title:"Ingreso del adjunto",created_at:"2026-12-30T01:00:00.000Z",updated_at:"2026-12-30T01:02:00.000Z"};
    return route.fulfill({json:req.method()==="POST"?{ok:true,conversation}:new URL(req.url()).searchParams.get("id")?{conversation,rows:[],next:null}:{rows:[conversation],next:null}});
   }
   if(path==="/api/niza/payment-adjustments"){
     const payment={id:9,amount:1000,budgetId:8,paidOn:"2026-12-30",concept:"",method:"efectivo"};
     if(req.method()==="GET")return route.fulfill({json:{patient:{id:71,name:"Prueba"},payments:writes?[]:[payment],budgets:[]}});
     if(body.action!=="void"||body.paymentId!==9||body.patientId!==71)errors.push("destino equivocado");
     if(!body.commit)return route.fulfill({json:{revision:"rev",summary:{action:"void",paymentId:9,before:payment,after:null,reason:body.reason}}});
     if(body.confirmed!==true||body.revision!=="rev")errors.push("sin confirmación");
     writes++;
     return route.fulfill({json:{action:"void",paymentId:9,saved:true,verified:true,adjustmentId:"audit"}});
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
     return route.fulfill({json:{found:true,patient:{id:71,name:"Ana Prueba",rut:variant==="no coincide"?"111111111":"123456785"}}});
   }
   if(path.startsWith("/api/documentos"))errors.push("No debe guardar ni emitir");
   return route.fulfill({json:{}});
  });
  await page.goto("http://localhost/");

  await page.addScriptTag({content:app.text});
  if(variant==="cartola"){
    await page.getByRole("button",{name:"Anular pago"}).first().click();
    await page.getByLabel("Motivo de anulación").fill("Duplicado");
    await page.getByText("Revisar pago",{exact:true}).click();
    await page.getByText("Confirmar anulación",{exact:true}).waitFor();
    assert.equal(writes,0);
    await page.getByText("Confirmar anulación",{exact:true}).click();
    await page.getByText("Pago anulado y verificado.").waitFor();
  }else{
  await page.getByText("Escribir a Niza",{exact:true}).first().click();
  const say=async(words,done)=>{
   await page.locator('[data-testid="niza-chat"] textarea').fill(words);
   await page.getByTestId("niza-chat-send").click();
   await page.getByTestId("niza-chat-history").getByText(done).waitFor();
  };
  const call="manage_patient_finance";
  plans.push({call,args:{patientId:71,action:"prepare",operation:"void_payment",paymentId:9,reason:"Duplicado"}},{say:"Revisión preparada"});
  await say("Anula el pago 9 por duplicado","Revisión preparada");
  const reviewId=replies.at(-1)?.reviewId;
  assert.ok(reviewId);
  const args={patientId:71,action:"apply",reviewId};
  plans.push({call,args},{say:"Revisión pendiente"});
  await say("Revisa la anulación","Revisión pendiente");
  const confirmationId=replies.at(-1)?.confirmationId;
  assert.ok(confirmationId);
  assert.equal(writes,0);
  plans.push({call,args:{...args,confirmationId}},{say:"Fin del ensayo"});
  await say("Sí, confirmo","Fin del ensayo");
  assert.equal(replies.at(-1)?.verified,true);
  }
  assert.equal(writes,1);
  assert.deepEqual(errors,[]);
  console.log("OK",profile,variant);
 }catch(e){failures++;console.error("FALLA",profile,variant,String(e.message).slice(0,500),errors,JSON.stringify(replies).slice(0,1800));}
 finally{await page.close();}
};
try{for(const [profile,ua] of profiles)await Promise.all(["cartola","chat"].map(v=>one(profile,ua,v)));}
finally{await browser.close();}
if(failures)process.exit(1);
