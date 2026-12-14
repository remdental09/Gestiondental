import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {setup as setupPublicConsent, TOKEN as PUBLIC_TOKEN} from "../tests/fixtures/consent-public-route.mjs";
const root=fileURLToPath(new URL("../",import.meta.url));
const visible=process.argv.includes("--visible");
const modulePath=process.env.STAGING_PLAYWRIGHT_MODULE;
if(!modulePath)throw Error("Define STAGING_PLAYWRIGHT_MODULE con la ruta absoluta a playwright/index.mjs.");
const {chromium}=await import(pathToFileURL(resolve(modulePath)).href);
const probe=createServer();
await new Promise((ok,fail)=>{probe.once("error",fail);probe.listen(0,"127.0.0.1",ok);});
const port=probe.address().port;await new Promise(ok=>probe.close(ok));
const origin="http://127.0.0.1:"+port;
const child=spawn(process.execPath,[resolve(root,"node_modules/vite/bin/vite.js"),"--config",resolve(root,"scripts/staging/browser/vite.config.mjs"),"--port",String(port)],{cwd:root,env:{PATH:process.env.PATH,HOME:process.env.HOME,SystemRoot:process.env.SystemRoot,TMP:process.env.TMP,TEMP:process.env.TEMP,CI:"true"},stdio:["ignore","pipe","pipe"]});
let logs="",exited=false,browser;
child.on("exit",()=>{exited=true;});child.on("error",e=>{exited=true;logs+=String(e);});
for(const pipe of [child.stdout,child.stderr])pipe.on("data",b=>{logs=(logs+b.toString()).slice(-12000);});
const fingerprint="a".repeat(64);
const med={nombre:"Producto ficticio",dosis:"Texto de prueba",via:"Prueba",cantidad:"Prueba",posologia:"",unidad:"",cada:"",cadaUnidad:"",duracion:"",duracionUnidad:"",indicaciones:""};
const initial=JSON.stringify({prescripcion:"Texto ficticio sin pauta clínica"});
let outcomes=[];
const pass=label=>{outcomes.push(label);console.log("OK "+label);};
try{
 let ready=false;for(let i=0;i<100&&!exited;i++){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ready=true;break;}}catch{}await delay(300);}
 if(!ready)throw Error("Vite aislado no disponible: "+logs);
 browser=await chromium.launch({headless:!visible,...(visible?{slowMo:450,args:["--window-size=650,1000"]}:{})});
 if(visible)console.log("Chromium visible · pruebas sintéticas. Observa sin intervenir para no alterar los resultados.");
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(10000);
 const errors=[];page.on("pageerror",e=>{errors.push(e.message);console.error("PAGEERROR",e.message);});
 page.on("console",msg=>{if(msg.type()==="error")console.error("BROWSER",msg.text());});
 page.on("response",response=>{if(response.status()>=500&&!new URL(response.url()).pathname.startsWith("/api/"))console.error("ASSET",response.status(),response.url());});
 let continuityMode=false,localFailure=null,syntheticNotes=[],syntheticDocs=[],consentMode=false,consentFail=false,holdDictation=null,releaseDictation=null;
 const requests=[];let previewStatus=200,emitStatus=200,holdPreview=null,releasePreview=null,transferStatus=200,voiceRecipient="fiction@example.invalid",voiceFingerprint=fingerprint,voiceMajor=false;
 // Sin red externa ni APIs reales, únicamente servidor de assets local y respuestas ficticias.
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(!url.pathname.startsWith("/api/"))return route.continue();
  const body=route.request().postDataJSON();requests.push({path:url.pathname,body});
  const respond=(status,value)=>route.fulfill({status,json:value});
  if(continuityMode){
   if(consentMode && url.pathname==="/api/documentos/enviar"){
    if(route.request().method()==="GET")return respond(200,{preview:{patientName:"Paciente ficticio de prueba",to:"fiction@example.invalid",from:"doctor@example.invalid"}});
    if(body.id!==52||body.expectedTo!=="fiction@example.invalid"||syntheticDocs.find(d=>d.id===52)?.signature?.status!=="firmado")return respond(409,{error:"No corresponde enviar PDF"});
    return respond(200,{ok:true,to:"fiction@example.invalid"});
   }
   if(consentMode && url.pathname==="/api/documentos/firma"){
    if(consentFail)return respond(502,{error:"Correo ficticio rechazado"});
    if(body.id!==52||body.action!=="correo"||body.expectedTo!=="fiction@example.invalid")return respond(403,{error:"Destino o acción incorrectos"});
    const doc=syntheticDocs.find(d=>d.id===52);if(!doc||doc.signature?.status==="firmado")return respond(409,{error:"Consentimiento no disponible"});
    doc.signature={status:"pendiente",linkActive:true,tokenExpiresAt:"2099-01-01T00:00:00Z",signerName:"",signerRole:"",signerRelation:"",image:"",signedAt:"",method:"",signatureHash:""};
    return respond(201,{signature:doc.signature,mailed:{to:body.expectedTo},link:{url:"https://example.invalid/firmar?t=ficticio"}});
   }
   if(url.pathname==="/api/dictation/structure"){if(holdDictation)await holdDictation;return localFailure?respond(200,localFailure):respond(503,{error:"Motor sintético no disponible"});}
   if(url.pathname==="/api/clinical"){
    if(route.request().method()==="GET")return respond(200,{patients:[{id:1,name:"Paciente ficticio de prueba",history:"",allergies:""}],notes:syntheticNotes,budgets:[],appointments:[],calendarEvents:[],periodontalExams:{},toothStatuses:{1:{teeth:{},surfaces:{},missingReason:{},crowns:{},history:[]}},clinicalImages:[]});
    if(body.action!=="addNote"||body.patientId!==1)return respond(403,{error:"Acción ajena a la prueba"});
    const note={id:syntheticNotes.length+1,patientId:1,title:body.title,body:body.body,clinicalDate:body.clinicalDate,date:body.clinicalDate,status:"vigente"};
    syntheticNotes.push(note);return respond(200,{note});
   }
   if(url.pathname==="/api/documentos"){
    if(route.request().method()==="GET")return respond(200,{documents:syntheticDocs});
    if(body.patientId!==1||body.kind!=="certificado")return respond(403,{error:"Documento fuera del fixture"});
    const document={id:syntheticDocs.length+1,patientId:1,kind:body.kind,title:"Certificado ficticio",status:"borrador",content:JSON.stringify(body.content),createdBy:"fixture",createdByName:"Profesional ficticio",createdAt:"2026-12-01",documentMark:""};
    syntheticDocs.push(document);return respond(200,{document});
   }
   if(url.pathname==="/api/clinica")return respond(200,{clinic:{clinicName:"Clínica ficticia",address:"",city:"",phone:"",email:"",logo:""}});
   if(url.pathname==="/api/prestador")return respond(200,{registration:null});
   if(url.pathname==="/api/documentos/imagen")return respond(200,{documentMark:""});
   if(url.pathname==="/api/aranceles")return respond(200,{prices:{}});
   // No se simula una emisión exitosa ni se permite salir de la red local.
   return respond(403,{error:"API no autorizada en fixture de continuidad"});
  }
  if(url.pathname==="/api/documentos/enviar")return respond(200,{preview:{patientName:"Paciente ficticio",to:voiceRecipient,from:"doctor@example.invalid"}});
  if(url.pathname==="/api/documentos/revision-emision"){
   if(holdPreview)await holdPreview;
   return respond(previewStatus,previewStatus===200?{documentId:7,patientId:body.patientId,content:initial,fingerprint:voiceFingerprint,requiresReason:true,review:{issues:[{kind:"coverage",message:"Límite ficticio"},...(voiceMajor?[{kind:"major",message:"Alerta ficticia"}]:[])]}}:{error:"Revisión ficticia no disponible"});
  }
  if(url.pathname==="/api/documentos/emitir")return respond(emitStatus,emitStatus===200?{document:{id:7,status:"emitido",verifyToken:"fiction-only"}}:{error:"La receta cambió. Repite el cribado."});
  if(url.pathname==="/api/documentos/traslado-farmacologico"){
   if(transferStatus!==200)return respond(transferStatus,{message:"Pauta ficticia desactualizada"});
   return respond(200,body.mode==="preview"?{preview:{medication:med,reference:{principle:"Producto ficticio",indication:"Prueba",presentation:"Prueba",source:"https://example.invalid",reviewId:1,version:"fixture"},exclusions:"Solo prueba",maximum:"Solo prueba",assessment:{issues:[]},fingerprint}}:{transferred:true,medication:med});
  }
  return route.abort();
 });
 await page.goto(origin);const card=page.getByTestId("prescription-issuance-review");
 await card.waitFor();assert.equal(errors.length,0,errors.join("; "));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));pass("Ancho móvil sin desbordamiento inicial");
 const review=card.getByRole("button",{name:"Revisar receta y antecedentes actuales"});
 const emit=card.getByRole("button",{name:"Confirmar revisión y emitir con QR"});
 const reason=card.getByRole("textbox",{name:/Fundamento clínico/});
 const check=card.getByRole("checkbox");
 const count=path=>requests.filter(x=>x.path.endsWith(path)).length;
 const listed=await page.evaluate(()=>window.stagingLiveUi("list_buttons",{}));
 assert.ok(!JSON.stringify(listed).includes("Revisar receta y antecedentes actuales"));assert.ok(!JSON.stringify(listed).includes("Principio activo exacto"));
 const denied=await page.evaluate(()=>window.stagingLiveUi("press_button",{label:"Revisar receta y antecedentes actuales"},true));
 assert.equal(denied.pressed,false);
 await review.evaluate(el=>el.click());assert.equal(count("/revision-emision"),0);pass("Niza y clic sintético no abren revisión humana");
 await review.click();await reason.waitFor();assert.equal(await emit.isDisabled(),true);
 await check.check();assert.equal(await emit.isDisabled(),true);
 await reason.fill("Fundamento ficticio");assert.equal(await check.isChecked(),false);
 await check.evaluate(el=>el.click());assert.equal(await check.isChecked(),false);assert.equal(await emit.isDisabled(),true);
 await check.focus();await check.press("Space");assert.equal(await check.isChecked(),true);assert.equal(await emit.isEnabled(),true);pass("Fundamento y confirmación humana por teclado obligatorios");
 const fill=await page.evaluate(()=>window.stagingLiveUi("fill_field",{label:"Fundamento clínico",text:"No autorizado"},true));
 assert.equal(await reason.inputValue(),"Fundamento ficticio");
 const deniedEmit=await page.evaluate(()=>window.stagingLiveUi("press_button",{label:"Confirmar revisión y emitir con QR"},true));assert.equal(deniedEmit.pressed,false);
 await emit.evaluate(el=>el.click());assert.equal(count("/emitir"),0);pass("Niza no escribe fundamento ni confirma emisión");
 emitStatus=409;await emit.click();await card.getByRole("alert").waitFor();assert.equal(await page.getByTestId("issue-state").textContent(),"Borrador");assert.equal(await emit.count(),0);pass("Huella obsoleta obliga a nueva revisión");
 emitStatus=200;await review.click();await reason.waitFor();assert.equal(await check.isChecked(),false);await reason.fill("Nuevo fundamento ficticio");await check.check();await emit.click();await page.waitForFunction(()=>document.querySelector('[data-testid="issue-state"]')?.textContent==="Emitido (simulado)");assert.equal(await card.count(),0);assert.equal(count("/emitir"),2);assert.equal(requests.filter(x=>x.path.endsWith("/emitir")).at(-1).body.rxReview.fingerprint,fingerprint);pass("Emisión confirmada actualiza vista solo tras respuesta");
 // Revisión en vuelo: cambiar paciente desmonta el formulario anterior.
 await page.getByTestId("switch-patient").click();await card.waitFor();
 holdPreview=new Promise(ok=>{releasePreview=ok;});const before=count("/revision-emision");
 await review.click();await page.waitForFunction(()=>document.querySelector('[data-testid="prescription-issuance-review"] button')?.textContent==="Procesando…");
 for(let i=0;i<40&&count("/revision-emision")===before;i++)await delay(25);
 assert.ok(count("/revision-emision")>before);
 await page.getByTestId("switch-patient").click();releasePreview();holdPreview=null;await delay(200);
 assert.equal(await card.getByText(/Paciente ficticio 3/).count(),1);assert.equal(await emit.count(),0);pass("Cambio de paciente descarta respuesta antigua");
 const transfer=page.getByTestId("pharmacology-transfer");
 const drug=transfer.getByRole("textbox",{name:"Principio activo exacto"});
 const indication=transfer.getByRole("textbox",{name:"Indicación exacta"});
 const presentation=transfer.getByRole("textbox",{name:"Presentación exacta"});
 const see=transfer.getByRole("button",{name:"Ver pauta revisada"});
 const apply=transfer.getByRole("button",{name:"Incorporar al borrador"});
 const confirm=transfer.getByRole("checkbox");
 assert.equal(await see.isDisabled(),true);await drug.fill("Producto ficticio");await indication.fill("Prueba");await presentation.fill("Prueba");
 await see.click();await apply.waitFor();assert.equal(await apply.isDisabled(),true);
 await confirm.check();await presentation.fill("Otro criterio");assert.equal(await apply.count(),0);pass("Cambiar criterios invalida pauta revisada");
 await see.click();await apply.waitFor();await confirm.check();transferStatus=409;await apply.click();await transfer.getByRole("alert").waitFor();assert.equal(await page.getByTestId("draft-state").textContent(),"Receta vacía");pass("Traslado rechazado no modifica borrador");
 transferStatus=200;await see.click();await apply.waitFor();await confirm.check();await apply.click();await page.waitForFunction(()=>document.querySelector('[data-testid="draft-state"]')?.textContent==="Pauta ficticia incorporada");assert.equal(await transfer.count(),0);assert.equal(count("/emitir"),2);pass("Traslado confirmado solo rellena borrador");
 // La misma función de preparación usada en Documentación, con endpoints ficticios.
 const voiceArgs={kind:"receta",documentId:7,emit:true,email:true};
 const voiceDoc={id:7,patientId:1,kind:"receta",status:"borrador",title:"Receta ficticia",content:initial,createdAt:"2026-12-12"};
 const voicePatient={id:1,name:"Paciente ficticio"};
 const prepare=(args)=>page.evaluate(({args,doc,patient})=>window.stagingPrepareDelivery(args,doc,patient),{args,doc:voiceDoc,patient:voicePatient});
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});
  const first=await prepare(voiceArgs);assert.equal(first.ok,false);assert.equal(first.result.requiresClinicalReason,false);assert.match(first.result.question,/00007.*fiction@example.invalid/);
  const approved=await prepare({...voiceArgs,confirmationId:first.result.confirmationId});assert.equal(approved.ok,true);assert.equal(approved.rxReview.channel,"voice");assert.equal(approved.rxReview.reason,"");assert.equal(approved.confirmedTo,"fiction@example.invalid");
  const replay=await prepare({...voiceArgs,confirmationId:first.result.confirmationId});assert.equal(replay.ok,false);pass("Voz: una confirmación y token no reutilizable, ancho "+width);
 }
 const first=await prepare(voiceArgs);voiceRecipient="other@example.invalid";
 const changed=await prepare({...voiceArgs,confirmationId:first.result.confirmationId});assert.equal(changed.ok,false);assert.match(changed.result.question,/other@example.invalid/);pass("Voz: cambio de destinatario obliga a confirmar de nuevo");
 voiceMajor=true;voiceFingerprint="b".repeat(64);const major=await prepare(voiceArgs);assert.equal(major.result.requiresClinicalReason,true);assert.deepEqual(major.result.clinicalAlerts,["Alerta ficticia"]);
 const missing=await prepare({...voiceArgs,confirmationId:major.result.confirmationId});assert.equal(missing.ok,false);
 const authorized=await prepare({...voiceArgs,confirmationId:missing.result.confirmationId,answer:"Fundamento ficticio"});assert.equal(authorized.ok,true);assert.equal(authorized.rxReview.reason,"Fundamento ficticio");pass("Voz: alerta mayor requiere fundamento");
 assert.equal(count("/emitir"),2);pass("Voz: la preparación nunca emite ni envía");

 // Continuidad: componentes reales de SpeakDent, API exclusivamente sintética.
 continuityMode=true;await page.goto(origin+"/continuity.html");
 await page.getByTestId("dictation-open").waitFor();
 const original="Control clínico ficticio. Pieza 2.4.";
 const corrected="Control clínico ficticio. Pieza 2.5.";
 const prepareClinical=(text)=>page.evaluate(t=>window.stagingPrepareClinical(t),text);
 const inspectClinical=(id)=>page.evaluate(id=>window.stagingClinicalPlan(id),id);
 const saveClinical=(reviewId,revision)=>page.evaluate(({reviewId,revision})=>window.stagingSaveClinical(reviewId,revision),{reviewId,revision});
 const prepared=await prepareClinical(original);assert.equal(prepared.motorFailed,true);
 await page.getByTestId("dictation-save-literal").waitFor();
 const plan=await inspectClinical(prepared.reviewId);assert.equal(plan.ready,true);assert.equal(plan.noteOnly,true);assert.equal(plan.body,original);
 await page.getByTestId("dictation-transcript").fill(corrected);
 const current=await inspectClinical(prepared.reviewId);assert.equal(current.ready,true);assert.equal(current.body,corrected);assert.notEqual(current.revision,plan.revision);
 const stale=await saveClinical(prepared.reviewId,plan.revision);assert.equal(stale.saved,false);assert.equal(syntheticNotes.length,0);
 const savedNote=await saveClinical(prepared.reviewId,current.revision);assert.equal(savedNote.saved,true);assert.equal(savedNote.verified,true);assert.equal(savedNote.noteOnly,true);
 assert.equal(syntheticNotes.length,1);assert.ok(syntheticNotes[0].body.startsWith(corrected+"\n\n"));assert.ok(!syntheticNotes[0].body.includes("Pieza 2.4."));
 assert.equal(syntheticNotes[0].clinicalDate,"2026-12-01");
 const duplicate=await saveClinical(prepared.reviewId,current.revision);assert.equal(duplicate.saved,false);assert.equal(syntheticNotes.length,1);
 pass("Fallo HTTP: texto editado confirmado, revisión anterior rechazada, relectura exacta y sin duplicados");
 await page.reload();await page.getByTestId("dictation-open").waitFor();
 localFailure=await page.evaluate(t=>window.stagingLocalFailure(t),original);
 await page.getByTestId("dictation-open").click();
 await page.getByTestId("dictation-transcript").fill(original);
 await page.getByTestId("dictation-structure").click();
 await page.getByTestId("dictation-ai-failed").waitFor();
 assert.equal(await page.getByTestId("dictation-evolution-body").count(),0);
 await page.getByTestId("dictation-transcript").fill(corrected);
 await page.getByTestId("dictation-save-literal").click();
 await page.getByText("Guardado y releído.",{exact:true}).waitFor();
 assert.equal(syntheticNotes.length,2);assert.ok(syntheticNotes[1].body.startsWith(corrected+"\n\n"));
 const clinicalWrites=requests.filter(r=>r.path==="/api/clinical"&&r.body);
 assert.equal(clinicalWrites.length,2);assert.ok(clinicalWrites.every(r=>r.body.action==="addNote"));
 pass("Fallo IA con propuesta local: una sola caja editable y dos guardados de nota sin cambios estructurados");
 // Motor real del componente, respuesta sintética lenta, epoch de voz simulado. No abre OpenAI.
 await page.reload();await page.getByTestId("dictation-open").waitFor();
 localFailure=await page.evaluate(t=>window.stagingHandoffProposal(t),original);
 holdDictation=new Promise(ok=>{releaseDictation=ok;});
 const priorCalls=count("/dictation/structure"),priorWrites=syntheticNotes.length;
 const handed=await page.evaluate(t=>window.stagingStartHandoff(t),original);
 assert.equal(handed.accepted,true);assert.equal(handed.voiceClosed,true);assert.equal(handed.phase,"processing");
 await page.waitForFunction(()=>window.stagingHandoffState?.phase==="processing");
 await page.getByTestId("dictation-transcript").waitFor();
 for(let i=0;i<40&&count("/dictation/structure")===priorCalls;i++)await delay(25);
 assert.equal(count("/dictation/structure"),priorCalls+1);
 const repeat=await prepareClinical(original);assert.equal(repeat.prepared,false);
 assert.equal(syntheticNotes.length,priorWrites);
 releaseDictation();holdDictation=null;
 const handedResult=await page.evaluate(()=>window.stagingHandoffPending);
 assert.equal(handedResult.prepared,true);assert.equal(handedResult.shown,true);assert.equal(handedResult.saved,false);
 assert.equal(handedResult.motorFailed,undefined);
 await page.getByTestId("dictation-evolution-body").waitFor();
 const notice=await page.evaluate(()=>window.stagingHandoffState);
 assert.equal(notice.phase,"proposal");assert.match(notice.text,/aún no está guardada/);
 assert.equal(count("/dictation/structure"),priorCalls+1);assert.equal(syntheticNotes.length,priorWrites);
 assert.equal(requests.filter(r=>r.path==="/api/clinical"&&r.body).length,2);
 pass("Dictado desacoplado: epoch de voz cerrado antes de respuesta lenta, misma hoja clínica, sin duplicados ni guardado automático");
 if(process.env.STAGING_REAL_LIVE==="1"){
  await page.reload();await page.getByTestId("dictation-open").waitFor();
  localFailure=null;
  const livePrepared=await prepareClinical(original);assert.equal(livePrepared.motorFailed,true);
  await page.getByTestId("dictation-save-literal").waitFor();
  await page.getByTestId("dictation-transcript").fill(corrected);
  const before=syntheticNotes.length;
  const {validateLiveClinicalFlow}=await import("./staging/live-clinical-flow.mjs");
  await validateLiveClinicalFlow({page,reviewId:livePrepared.reviewId,notesCount:()=>syntheticNotes.length,expectedBody:corrected});
  assert.equal(syntheticNotes.length,before+1);assert.ok(syntheticNotes.at(-1).body.startsWith(corrected+"\n\n"));assert.equal(syntheticNotes.at(-1).patientId,1);
  pass("GPT-Live real: autorización explícita, guardado en componente clínico, relectura y rechazo de repetición");
 }
 await page.goto(origin+"/continuity.html?documents=1");await page.waitForFunction(()=>window.stagingDocumentReady?.());
 const docCall=(args)=>page.evaluate(args=>window.stagingDocument(args),{kind:"certificado",...args});
 const partial=await docCall({motivo:"Control ficticio"});assert.equal(partial.ready,false);assert.equal(partial.canSaveDraft,true);assert.match(partial.summary,/Control ficticio/);
 const blocked=await docCall({save:true,expectedRevision:partial.revision});assert.equal(blocked.saved,false);assert.equal(syntheticDocs.length,0);
 const edited=await docCall({observaciones:"Pendiente de completar"});assert.notEqual(edited.revision,partial.revision);
 const staleDoc=await docCall({save:true,allowIncompleteDraft:true,expectedRevision:partial.revision});assert.equal(staleDoc.saved,false);assert.equal(syntheticDocs.length,0);
 const combined=await docCall({save:true,allowIncompleteDraft:true,expectedRevision:edited.revision,emit:true});assert.equal(combined.saved,false);assert.equal(syntheticDocs.length,0);
 const draft=await docCall({save:true,allowIncompleteDraft:true,expectedRevision:edited.revision});assert.equal(draft.saved,true,JSON.stringify(draft));assert.equal(draft.incompleteDraft,true,JSON.stringify(draft));assert.equal(syntheticDocs.length,1);assert.equal(syntheticDocs[0].status,"borrador");assert.equal(JSON.parse(syntheticDocs[0].content).observaciones,"Pendiente de completar");
 const repeated=await docCall({save:true,allowIncompleteDraft:true,expectedRevision:edited.revision});assert.equal(repeated.saved,false,JSON.stringify(repeated));assert.equal(syntheticDocs.length,1);
 assert.equal(count("/emitir"),2);pass("Borrador incompleto: revisión exacta y autorización separada de emisión");
 // Consentimientos: ejecuta el manejador real de Documentación, no solo una función auxiliar.
 consentMode=true;
 syntheticDocs.push({id:52,patientId:1,kind:"consentimiento",title:"Consentimiento ficticio",status:"emitido",content:JSON.stringify({procedimiento:"Procedimiento ficticio",descripcion:"Prueba",riesgos:"Prueba",alternativas:"Prueba"}),createdBy:"fixture",createdByName:"Profesional ficticio",createdAt:"2026-12-12",issuedAt:"2026-12-12",documentMark:"",verifyToken:"fiction-only",contentHash:"c".repeat(64),registration:{status:"aprobado",qrUrl:"https://example.invalid/registro",fullName:"Profesional ficticio",profession:"Cirujano dentista",regSis:"1",specialties:[]},signature:null});
 await page.setViewportSize({width:390,height:844});
 await page.reload();await page.waitForFunction(()=>window.stagingDocumentReady?.());
 const consentArgs={kind:"consentimiento",documentId:52,emit:true,email:true};
 const consentCall=args=>page.evaluate(args=>window.stagingDocument(args),args);
 let question=await consentCall(consentArgs);
 assert.equal(question.needsVoiceConfirmation,true,JSON.stringify(question));assert.match(question.question,/00052.*firma remota.*fiction@example.invalid/);
 const signatureCount=()=>requests.filter(r=>r.path==="/api/documentos/firma").length;
 const pdfCount=()=>requests.filter(r=>r.path==="/api/documentos/enviar"&&r.body).length;
 assert.equal(signatureCount(),0);assert.equal(pdfCount(),0);
 consentFail=true;
 const failedConsent=await consentCall({...consentArgs,confirmationId:question.confirmationId});
 assert.equal(failedConsent.emailed,false,JSON.stringify(failedConsent));assert.equal(pdfCount(),0);
 consentFail=false;
 question=await consentCall(consentArgs);
 const requested=await consentCall({...consentArgs,confirmationId:question.confirmationId});
 assert.equal(requested.emailed,true,JSON.stringify(requested));assert.equal(requested.signatureRequested,true);assert.equal(requested.signed,false);
 await page.getByTestId("consent-link-pending").waitFor();
 assert.equal(signatureCount(),2);assert.equal(pdfCount(),0);
 assert.equal((await consentCall({...consentArgs,confirmationId:question.confirmationId})).emailed,false);
 assert.equal(signatureCount(),2);
 pass("Consentimiento móvil: confirmación, error de correo, enlace pendiente y no reenvío de confirmación consumida");
 // Simula que el paciente firmó en el endpoint público; la tarjeta debe releer el estado.
 const consent=syntheticDocs.find(d=>d.id===52);
 const syntheticSignature=await page.evaluate(()=>{const canvas=document.createElement("canvas");canvas.width=240;canvas.height=90;const ctx=canvas.getContext("2d");ctx.strokeStyle="#173c7a";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(12,63);ctx.lineTo(64,22);ctx.lineTo(91,61);ctx.lineTo(145,30);ctx.lineTo(205,60);ctx.stroke();return canvas.toDataURL("image/png");});
 consent.signature={...consent.signature,status:"firmado",linkActive:false,signerName:"Paciente ficticio",signerRole:"paciente",signedAt:"2026-12-12T12:00:00Z",method:"remota",signatureHash:"d".repeat(64),image:syntheticSignature};
 await page.getByTestId("consent-signed").waitFor({timeout:18000});
 await page.waitForFunction(()=>{const image=document.querySelector('[data-testid="patient-signature-image"]');return image instanceof HTMLImageElement&&image.complete&&image.naturalWidth===240;});
 await page.setViewportSize({width:1280,height:844});
 question=await consentCall(consentArgs);assert.equal(question.needsVoiceConfirmation,true);assert.doesNotMatch(question.question,/firma remota/);
 const signedPdf=await consentCall({...consentArgs,confirmationId:question.confirmationId});
 assert.equal(signedPdf.emailed,true,JSON.stringify(signedPdf));assert.equal(signatureCount(),2);assert.equal(pdfCount(),1);
 pass("Consentimiento firmado: relectura automática y envío PDF sin crear otro enlace");
 // Página pública real, con base en memoria y correo simulado: no se conecta a producción.
 for(const mobile of [true,false]){
  const publicRoute=await setupPublicConsent();
  const publicPage=await browser.newPage({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile});
  publicPage.on("pageerror",e=>errors.push(e.message));
  await publicPage.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin||u.pathname!=="/api/firmar")return route.abort();
   const response=await publicRoute[req.method()](new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.method()==="POST"?{body:req.postData()}: {})}));
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  });
  await publicPage.goto(origin+"/api/firmar?t="+PUBLIC_TOKEN);
  const rut=publicPage.getByLabel("RUT completo del paciente");
  assert.equal(await rut.inputValue(),"");
  await rut.pressSequentially("123456785");
  assert.equal(await rut.inputValue(),"12.345.678-5");
  await rut.press("Backspace");assert.equal(await rut.inputValue(),"1.234.567-8");
  await rut.fill("1234567k");assert.equal(await rut.inputValue(),"1.234.567-K");
  await rut.fill("6785");assert.equal(await rut.inputValue(),"678-5");
  await publicPage.locator("#accept").check();
  const pad=publicPage.locator("#pad");await pad.scrollIntoViewIfNeeded();
  const rect=await pad.boundingBox();assert.ok(rect);
  const points=[[.1,.65],[.3,.25],[.5,.75],[.7,.2],[.88,.65]].map(([x,y])=>({x:rect.x+x*rect.width,y:rect.y+y*rect.height}));
  if(mobile){
   const cdp=await publicPage.context().newCDPSession(publicPage);
   await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[points[0]]});
   for(const point of points.slice(1))await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[point]});
   await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
   await cdp.detach();
  }else{
   await publicPage.mouse.move(points[0].x,points[0].y);await publicPage.mouse.down();
   for(const point of points.slice(1))await publicPage.mouse.move(point.x,point.y,{steps:5});
   await publicPage.mouse.up();
  }
  await publicPage.locator("#send").click();
  await publicPage.getByRole("alert").filter({hasText:"no coincide con la ficha"}).waitFor();
  assert.equal(publicRoute.rows.consentSignatures[0].status,"pendiente");
  assert.equal(publicRoute.copies.length,0);
  await rut.fill("123456785");assert.equal(await rut.inputValue(),"12.345.678-5");
  assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await publicPage.locator("#send").click();
  await publicPage.getByText("Firma registrada ✔",{exact:true}).waitFor();
  assert.equal(publicRoute.rows.consentSignatures[0].status,"firmado");assert.equal(publicRoute.copies.length,1);
  await publicPage.close();
  pass("Firma pública "+(mobile?"táctil móvil":"escritorio")+": RUT completo, máscara, K, rechazo de sufijo y firma registrada");
 }
 assert.equal(errors.length,0,errors.join("; "));
 console.log(JSON.stringify({allPassed:true,scenarios:outcomes.length,outcomes}));
 if(visible){console.log("Pruebas aprobadas. Puedes observar el resultado final; Chromium se cerrará en 8 segundos.");await delay(8000);}
}catch(error){console.error("Servidor Vite (diagnóstico de prueba):",logs);throw error;}finally{if(browser)await browser.close();child.kill();for(let i=0;i<20&&!exited;i++)await delay(100);if(!exited)child.kill("SIGKILL");}
