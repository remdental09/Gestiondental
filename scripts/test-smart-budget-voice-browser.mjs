import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash,randomUUID} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
const modulePath=process.env.BUDGET_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import("playwright");
const server=await createServer({configFile:false,plugins:[react()],css:{postcss:{plugins:[tailwindcss()]}},resolve:{alias:{"@":process.cwd()}},server:{host:"127.0.0.1",port:5180,strictPort:true}});
const origin="http://127.0.0.1:5180";
const out=resolve("artifacts/smart-budget-browser");
const pdf=await PDFDocument.create();pdf.addPage().drawText("Presupuesto ficticio - prueba sin correo real",{x:40,y:700});
const bytes=Buffer.from(await pdf.save()),digest=createHash("sha256").update(bytes).digest("hex");
let browser;
try{
 await server.listen();await mkdir(out,{recursive:true});browser=await chromium.launch(process.env.BUDGET_CHROMIUM_PATH?{executablePath:process.env.BUDGET_CHROMIUM_PATH,args:["--no-sandbox"]}:{});
 for(const [name,width,height,mobile] of [["desktop",1280,850,false],["mobile",390,844,true]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
  const page=await context.newPage();page.setDefaultTimeout(25000);
  let sent=0;let uncertain=false;let payload=null;let format=null;
  await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.protocol==="blob:"||url.protocol==="data:")return route.continue();
   if(url.origin!==origin)return route.abort();
   if(url.pathname==="/api/presupuesto/formato"){
    // The format is imported from the real module, not a synthetic approximation.
    format??=await page.evaluate(()=>window.fixtureFormat);
    return route.fulfill({json:{format,hasLogo:false,logoEmbeddable:false}});
   }
   if(url.pathname==="/api/presupuesto/pdf")return route.fulfill({body:bytes,headers:{"Content-Type":"application/pdf","X-Format-Editable":"1","X-Budget-Issued-At":new Date().toISOString(),"X-Budget-Digest":digest}});
   if(url.pathname==="/api/presupuesto/enviar"){
    if(route.request().method()==="GET")return uncertain?route.fulfill({status:409,json:{uncertain:true,error:"Envío pendiente de verificar",pending:{receiptId:"fake-receipt",state:"uncertain",createdAt:"2026-12-12",canReconcile:true}}}):route.fulfill({json:{preview:{to:"paciente@example.test",from:"clinica@example.test"}}});
    sent++;payload=route.request().postDataJSON();
    if(uncertain)return route.fulfill({status:502,json:{error:"Resultado incierto ficticio"}});
    return route.fulfill({json:{ok:true,to:"paciente@example.test",from:"clinica@example.test",
      issuedAt:payload.confirmation.issuedAt,digest,receiptId:randomUUID(),replayed:false}});
   }
   if(url.pathname.startsWith("/api/"))return route.fulfill({status:403,json:{error:"No corresponde al fixture"}});
   return route.continue();
  });
  await page.goto(origin+"/tests/browser/smart-budget-voice.html");
  const voice=(name,args={})=>page.evaluate(({name,args})=>window.voiceBudget(name,{patientId:77,budgetId:99,...args}),{name,args});
  const waitPreview=async(mode)=>{
   for(let i=0;i<50;i++){const result=await voice("preview_budget_pdf",{mode});if(result.shown===true)return;await page.waitForTimeout(250);}
   throw Error("La vista real del PDF no quedó lista: "+mode);
  };
  await waitPreview("detailed");
  assert.equal((await voice("output_budget_pdf",{patientId:78,mode:"detailed",destination:"pdf"})).ok,false);
  assert.equal((await voice("output_budget_pdf",{mode:"total",destination:"pdf"})).ok,false);
  const [download,output]=await Promise.all([page.waitForEvent("download"),voice("output_budget_pdf",{mode:"detailed",destination:"pdf"})]);
  assert.equal(output.downloadRequested,true,JSON.stringify(output));
  assert.match(download.suggestedFilename(),/99\.pdf$/);
  assert.equal(sent,0);
  // Intercept the print/viewer handoff: no physical printer and no real popup in this test.
  await page.evaluate(()=>{
    window.fixturePrintCalls=0;window.fixtureViewerCalls=0;
    window.fixtureOriginalOpen=window.open;
    window.open=()=>{window.fixtureViewerCalls++;return window;};
    const frame=document.querySelector('iframe[title="Vista previa del presupuesto en PDF"]');
    try{if(frame?.contentWindow){frame.contentWindow.focus=()=>{};frame.contentWindow.print=()=>{window.fixturePrintCalls++;};}}catch{}
  });
  const print=await voice("output_budget_pdf",{mode:"detailed",destination:"printer"});
  assert.ok(print.printRequested===true||print.viewerOpened===true,JSON.stringify(print));
  assert.equal(print.printed,undefined);
  await page.evaluate(()=>{window.open=window.fixtureOriginalOpen;});
  assert.equal(sent,0);
  assert.equal((await voice("prepare_budget_email",{patientId:78})).ok,false);
  const prep=await voice("prepare_budget_email");assert.equal(prep.prepared,true);assert.equal(prep.to,"paciente@example.test");
  const question=await voice("send_budget_email",{reviewId:prep.reviewId});assert.equal(question.needsVoiceConfirmation,true,JSON.stringify(question));assert.equal(sent,0);
  await waitPreview("total");
  const stale=await voice("send_budget_email",{reviewId:prep.reviewId,confirmationId:question.confirmationId});assert.equal(stale.sent,false);assert.equal(sent,0);
  const prep2=await voice("prepare_budget_email");assert.equal(prep2.prepared,true,JSON.stringify(prep2));
  const q2=await voice("send_budget_email",{reviewId:prep2.reviewId});assert.equal(q2.needsVoiceConfirmation,true,JSON.stringify(q2));assert.equal(sent,0);
  const done=await voice("send_budget_email",{reviewId:prep2.reviewId,confirmationId:q2.confirmationId});assert.equal(done.sent,true,JSON.stringify(done));assert.equal(done.receiptVerified,true);assert.ok(done.receiptId);assert.equal(sent,1);
  assert.equal(payload.mode,"total");assert.equal(payload.budgetId,99);assert.equal(payload.confirmation.digest,digest);assert.equal(payload.confirmation.to,"paciente@example.test");
  const replay=await voice("send_budget_email",{reviewId:prep2.reviewId,confirmationId:q2.confirmationId});assert.equal(replay.sent,false,JSON.stringify(replay));assert.equal(sent,1);
  const closeReview=await voice("prepare_budget_email");assert.equal(closeReview.prepared,true,JSON.stringify(closeReview));
  const closeQuestion=await voice("send_budget_email",{reviewId:closeReview.reviewId});assert.equal(closeQuestion.needsVoiceConfirmation,true);
  const closed=await voice("close_budget_preview");assert.equal(closed.closed,true,JSON.stringify(closed));
  await page.getByRole("button",{name:"Abrir PDF ficticio"}).waitFor({state:"visible"});
  await page.getByRole("button",{name:"Abrir PDF ficticio"}).click();
  await waitPreview("detailed");
  const cancelled=await voice("send_budget_email",{reviewId:closeReview.reviewId,confirmationId:closeQuestion.confirmationId});assert.equal(cancelled.sent,false,JSON.stringify(cancelled));assert.equal(sent,1);
  const prep3=await voice("prepare_budget_email");assert.equal(prep3.prepared,true,JSON.stringify(prep3));
  const q3=await voice("send_budget_email",{reviewId:prep3.reviewId});assert.equal(q3.needsVoiceConfirmation,true,JSON.stringify(q3));uncertain=true;
  const failed=await voice("send_budget_email",{reviewId:prep3.reviewId,confirmationId:q3.confirmationId});assert.equal(failed.uncertain,true,JSON.stringify(failed));assert.equal(sent,2);
  const blocked=await voice("prepare_budget_email");assert.equal(blocked.uncertain,true);assert.equal(sent,2);
  const safeClose=await voice("close_budget_preview");assert.equal(safeClose.closed,true);assert.equal(safeClose.uncertain,true);
  await page.getByRole("button",{name:"Abrir PDF ficticio"}).waitFor({state:"visible"});
  await page.getByRole("button",{name:"Abrir PDF ficticio"}).click();
  await waitPreview("detailed");
  await page.getByRole("region",{name:"Verificar envío incierto"}).waitFor({state:"visible"});
  const stillBlocked=await voice("prepare_budget_email");assert.equal(stillBlocked.uncertain,true);assert.equal(sent,2);
  await page.screenshot({path:resolve(out,name+"-voz-pdf.png"),fullPage:true});
  console.log(name+": PDF visible, ficha exacta, autorización de un solo uso, cambio de modo, envío simulado e incertidumbre comprobados");
  const report=await page.evaluate(async()=>{
   const {cases}=await import("/tests/browser/niza-context-cases.mjs");
   const {navigationBlocked,routeLiveContext,watchLiveEdits}=await import("/lib/live-context-route.ts");
   const failed=[];
   for(const scenario of cases)if(!await scenario.run())failed.push(scenario.label);
   const root=document.implementation.createHTMLDocument("Datos ficticios");
   root.body.innerHTML='<div role="dialog" data-testid="appointment-mail-dialog"><span data-testid="appointment-mail-sent">Enviado</span><button data-slot="dialog-close">Cerrar</button></div>';
   root.querySelector("button").onclick=()=>root.body.replaceChildren();
   if(navigationBlocked(root)||root.body.children.length)failed.push("comprobante abierto");
   root.body.innerHTML='<div role="dialog"><textarea>pendiente</textarea></div>';
   if(!navigationBlocked(root)||!root.querySelector("textarea"))failed.push("proteger borrador");
   const form=document.createElement("main");
   form.innerHTML='<form><textarea>original</textarea></form>';
   document.body.append(form);
   form.querySelector("textarea").value="cambio pendiente";
   if(!navigationBlocked(document))failed.push("edición en curso");
   form.innerHTML='<input value="original">';
   const stop=watchLiveEdits(document);
   const input=form.querySelector("input");
   input.value="nuevo";
   input.dispatchEvent(new Event("input",{bubbles:true}));
   input.defaultValue=input.value;
   if(!navigationBlocked(document))failed.push("campo controlado fuera del formulario");
   stop();
   form.remove();
   const view={section:"Agenda"};
   let navigations=0;
   const problem=await routeLiveContext("structure_clinical_evolution",{patientId:7},{
     screen:()=>view,active:()=>true,blocked:()=>false,
     navigate:t=>{navigations++;requestAnimationFrame(()=>Object.assign(view,{section:"Ficha clínica",patientId:t.patientId}));return {shown:true}},
     wait:()=>new Promise(r=>requestAnimationFrame(r))
   });
   if(problem||navigations!==1||view.patientId!==7)failed.push("transición de ficha");
   return {count:cases.length,failed};
  });
  assert.deepEqual(report,{count:100,failed:[]});
  console.log(name+": 100 casos de contexto y cinco pruebas de DOM y transición aprobados");
  await context.close();
 }
}finally{await browser?.close();await server.close();}
