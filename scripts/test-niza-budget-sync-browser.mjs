import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.BUDGET_PLAYWRIGHT_MODULE || "playwright");
// Motor real de borradores sobre D1 local (Miniflare): el borrador vive en el servidor, no en la pantalla.
const {runDraftOperation} = await import("../lib/budget-draft-service.ts");
const {Miniflare} = createRequire(require.resolve("wrangler"))("miniflare");
const draftMf = new Miniflare({modules:true,script:"export default {fetch(){return new Response('x')}}",compatibilityDate:"2026-05-01",d1Databases:{DB:"niza-sync-"+randomUUID()}});
const draftDb = await draftMf.getD1Database("DB");
await draftDb.batch(readFileSync(new URL("../drizzle/0079_budget_drafts.sql",import.meta.url),"utf8").replace(/^--(?!>).*$/gm,"").split("--> statement-breakpoint").map(x=>x.trim()).filter(Boolean).map(x=>draftDb.prepare(x)));
const server = await createServer({configFile:false,plugins:[react()],css:{postcss:{plugins:[tailwindcss()]}},
  resolve:{alias:{"@":process.cwd()}},define:{__BUILD_TIME__:JSON.stringify("2026-12-19T12:00:00Z")},
  server:{host:"127.0.0.1",port:5182,strictPort:true}});
const origin = "http://127.0.0.1:5182";
const patient = {id:7,name:"Paciente Ejemplo",birthDate:"1990-01-01",rut:"",phone:"",email:"",reason:"",status:"Activo",allergies:"",history:""};
const conversation = {id:"12345678-1234-4234-8234-123456789abc",title:"Nueva conversación",created_at:"2026-12-19T12:00:00Z",updated_at:"2026-12-19T12:00:00Z"};
const clinical = {viewer:{name:"Profesional de prueba",email:"profesional@example.test",clinicName:"Clínica de prueba",
  registered:true,spaceRole:"titular",budgetCreationScope:"a".repeat(64)},patients:[patient],notes:[],budgets:[],payments:[],
  appointments:[],calendarEvents:[],periodontalExams:{},toothStatuses:{},clinicalImages:[]};
const call = (name,args,step) => ({type:"function_call",name,arguments:JSON.stringify(args),call_id:"call-"+step+"-"+name+"-"+crypto.randomUUID()});
const message = text => ({type:"message",role:"assistant",content:[{type:"output_text",text}]});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.BUDGET_CHROMIUM_PATH?{executablePath:process.env.BUDGET_CHROMIUM_PATH,args:["--no-sandbox"]}:{});
  const out = resolve(process.env.NIZA_SCREENSHOT_DIR || "/tmp/speakdent-niza-sync");
  await mkdir(out,{recursive:true});
  for (const [label,viewport] of [["móvil",{width:390,height:844}],["escritorio",{width:1280,height:850}]]) {
    clinical.budgets=[];
    const page = await browser.newPage({viewport});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    const actions = [], toolResults=[];
    let pendingDiscard=null, nativeDialogs=0;
    page.on("dialog",dialog=>{nativeDialogs++;void dialog.dismiss();});
    let writes=0;
    await page.route("**/*",async route=>{
      const url = new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(!url.pathname.startsWith("/api/"))return route.continue();
      if(url.pathname==="/api/clinical"){
        if(route.request().method()==="POST"&&route.request().postDataJSON().action==="listBudgetTrash")
          return route.fulfill({json:{trash:[]}});
        if(route.request().method()==="POST"){
          const body=route.request().postDataJSON();
          if(body.action==="addBudget"){
            writes++;
            const budget={id:99,patientId:body.patientId,title:body.title,items:body.items,date:"2026-12-19",status:"Borrador"};
            clinical.budgets=[budget];
            return route.fulfill({json:{budget}});
          }
        }
        return route.fulfill({json:clinical});
      }
      if(url.pathname==="/api/niza/chat/history"){
        if(route.request().method()==="POST")return route.fulfill({json:{ok:true,conversation}});
        return route.fulfill({json:url.searchParams.has("id")?{conversation,rows:[],next:null}:{rows:[conversation],next:null}});
      }
      if(url.pathname==="/api/niza/chat"){
        const body=route.request().postDataJSON(), input=body.input??[];
        const user=input.find(item=>item.role==="user")?.content?.[0]?.text??"";
        const last=input.filter(item=>item.type==="function_call_output").at(-1);
        if(last)toolResults.push({step:body.step,output:last.output});
        let output;
        if(user.includes("hacer un presupuesto")){
          output=body.step===0?[call("find_patient",{query:"Paciente Ejemplo"},0)]:
            body.step===1?[call("open_budget_draft",{patientId:7},1)]:
            // Simula un intento prematuro del modelo de abrir la sección y el borrador.
            body.step===2?[call("open_section",{section:"Presupuestos"},2)]:
            body.step===3?[call("show_budget_draft",{patientId:7},3)]:
            body.step===4?[call("press_button",{label:"Nuevo presupuesto"},4)]:[message("¿Qué tratamiento y valor quieres incluir?")];
        }else if(user.includes("Agrega")){
          if(body.step===0)output=[call("search_budget_tariffs",{query:"Control ficticio"},0)];
          else if(body.step===1)output=[call("get_budget_draft",{patientId:7},1)];
          else if(body.step===2){
            const draft=JSON.parse(last.output);
            output=[call("edit_budget_draft",{patientId:7,revision:draft.revision,operation:"add",row:{label:"Control ficticio",unitPrice:12000}},2)];
          }else output=[message("El borrador incluye un control ficticio por $12.000. ¿Deseas agregar algo más?")];
        }else if(user.includes("Muéstrame") || user==="¿Puedes abrirlo?"){
          output=body.step===0?[call("show_budget_draft",{patientId:7},0)]:[message("Abrí el borrador para revisión.")];
        }else if(user.includes("guarda y envíalo")){
          // El modelo intenta consultar el estado. El ejecutor debe recuperar la orden de guardado.
          output=body.step===0?[call("get_budget_operation_status",{patientId:7},0)]:[message("Presupuesto compuesto guardado.")];
        }else if(user==="Guárdalo ahora"){
          // Simula que el modelo intenta pulsar Abrir cuando la orden es guardar desde la lista.
          output=body.step===0?[call("press_button",{label:"Abrir"},0)]:[message("Borrador de lista guardado.")];
        }else if(user==="Descártalo ahora"){
          if(body.step===0)output=[call("press_button",{label:"Descartar"},0)];
          else {
            pendingDiscard=JSON.parse(last.output);
            assert.equal(pendingDiscard.needsVoiceConfirmation,true);
            output=[message(pendingDiscard.question)];
          }
        }else if(user==="Sí"&&pendingDiscard){
          if(body.step===0)output=[call("discard_budget_draft",{...pendingDiscard.arguments,confirmationId:pendingDiscard.confirmationId},0)];
          else output=[message("Borrador de lista descartado.")];
        }else if(user.includes("Guárdalo")){
          if(body.step===0)output=[call("get_budget_draft",{patientId:7},0)];
          else if(body.step===1)output=[call("save_budget_draft",{patientId:7,revision:JSON.parse(last.output).revision},1)];
          else output=[message("Presupuesto guardado y verificado.")];
        }else output=[message("Esperando.")];
        return route.fulfill({json:{output}});
      }
      if(url.pathname==="/api/live/action"){
        const body=route.request().postDataJSON();actions.push(body.name);
        return route.fulfill({json:body.name==="find_patient"?{patients:[patient]}:{ok:true}});
      }
      if(url.pathname==="/api/presupuesto/borradores"){
        const {op,...rest}=route.request().postDataJSON();
        return route.fulfill({json:await runDraftOperation(op,rest,{db:draftDb,owner:{space:"espacio-"+label,user:"dentista"},
          patient:async id=>clinical.patients.find(x=>x.id===id)??null,budgetSource:async()=>null,hasPayments:async()=>false,
          readBudget:async id=>{const b=clinical.budgets.find(x=>x.id===id);return b?{id:b.id,patientId:b.patientId,title:b.title,items:b.items,parentBudgetId:null}:null},
          persist:async input=>{
            if(input.action!=="addBudget")return {status:400,body:{error:"no simulado"}};
            const prior=clinical.budgets.find(b=>b.creationRequestId===input.creationRequestId);
            if(prior)return {status:200,body:{budget:{id:prior.id,patientId:prior.patientId},replayed:true}};
            writes++;
            const budget={id:99,patientId:input.patientId,title:input.title,items:input.items,creationRequestId:input.creationRequestId,date:"2026-12-19",status:"Borrador"};
            clinical.budgets=[budget];
            return {status:201,body:{budget:{id:99,patientId:input.patientId}}};
          }})});
      }
      if(url.pathname==="/api/live/budget-tariffs")return route.fulfill({json:{matches:[]}});
      return route.fulfill({status:404,json:{error:"Servicio simulado no disponible."}});
    });
    await page.goto(origin+"/tests/browser/niza-budget-sync.html?niza=1");
    await page.locator('[data-testid="niza-desktop-expand"]:visible, [data-testid="niza-launcher"]:visible, [data-testid="niza-phone-hands-free"]:visible').first().waitFor();
    if(await page.getByTestId("niza-desktop-expand").isVisible()) await page.getByTestId("niza-desktop-expand").click();
    await page.getByRole("button",{name:"Escribir a Niza"}).first().click({timeout:45000});
    const input=page.getByRole("textbox",{name:"Mensaje para Niza"});
    const send=async text=>{await input.fill(text);await page.getByTestId("niza-chat-send").click();};
    try {
    const originalSection=await page.locator("main h1").first().textContent();
    await send("¿Puedes hacer un presupuesto para Paciente Ejemplo?");
    await page.getByText("¿Qué tratamiento y valor quieres incluir?",{}).waitFor();
    assert.equal(await page.getByRole("dialog").count(),0);
    assert.equal(await page.locator("main h1").first().textContent(),originalSection);
    await input.fill("Texto que estoy escribiendo");
    await page.waitForTimeout(400);
    assert.equal(await input.inputValue(),"Texto que estoy escribiendo");
    await send("Agrega un control ficticio por 12000");
    await page.getByText("El borrador incluye un control ficticio por $12.000. ¿Deseas agregar algo más?",{}).waitFor();
    assert.equal(await page.getByRole("dialog").count(),0);
    assert.equal(await page.locator("main h1").first().textContent(),originalSection);
    await page.screenshot({path:resolve(out,label+"-sin-ventanas.png")});
    await send("¿Puedes abrirlo?");
    await page.getByRole("dialog").waitFor();
    assert.equal(await page.getByRole("dialog").count(),1);
    await page.waitForTimeout(700);
    const values=await page.getByRole("dialog").locator("input").evaluateAll(inputs=>inputs.map(input=>input.value));
    assert.ok(values.includes("Control ficticio"),JSON.stringify(values));
    await page.screenshot({path:resolve(out,label+"-vista-solicitada.png")});
    const saveControl=await page.evaluate(async()=>{
      const {isBudgetEditorSaveControl}=await import("/lib/niza-budget-ui-save.ts");
      const {refFor,elementForRef}=await import("/lib/live-refs.ts");
      const dialog=document.querySelector("[data-niza-budget-editor]");
      const button=Array.from(dialog.querySelectorAll("button")).find(el=>el.textContent.trim()==="Guardar");
      return {byLabel:isBudgetEditorSaveControl("press_button",{label:"Guardar"},dialog,elementForRef),
        byRef:isBudgetEditorSaveControl("click",{ref:refFor(button)},dialog,elementForRef)};
    });
    assert.deepEqual(saveControl,{byLabel:true,byRef:true});
    await page.getByRole("dialog").getByRole("button",{name:"Cerrar"}).first().click();
    await page.getByRole("dialog").waitFor({state:"hidden"});
    await send("Ok guarda y envíalo");
    await page.getByText("Presupuesto compuesto guardado.").waitFor();
    assert.ok(toolResults.some(r=>{try{return JSON.parse(r.output).saved===true&&JSON.parse(r.output).verified===true;}catch{return false;}}));
    assert.equal(writes,1);
    assert.equal(await page.getByRole("dialog").count(),0);
    assert.ok(actions.includes("find_patient"));
    // Borradores ficticios del servidor, visibles en la lista sin abrir el editor.
    const ctx={db:draftDb,owner:{space:"espacio-"+label,user:"dentista"},
      patient:async id=>id===7?patient:null,budgetSource:async()=>null,hasPayments:async()=>false,
      readBudget:async()=>null,persist:async()=>({status:500,body:{}})};
    const seed=async name=>{
      const draft=await runDraftOperation("create",{patientId:7,newDraft:true},ctx);
      assert.equal(draft.ok,true);
      const edited=await runDraftOperation("edit",{draftId:draft.draftId,patientId:7,revision:draft.revision,
        operation:"add",row:{label:name,unitPrice:12000}},ctx);
      assert.equal(edited.changed,true);
      await page.evaluate(()=>window.dispatchEvent(new Event("gd-budget-drafts-changed")));
      await page.getByTestId("budget-open-drafts").getByText(name,{exact:false}).waitFor();
      return draft.draftId;
    };
    const toSave=await seed("Control de lista ficticio");
    await send("Guárdalo ahora");
    await page.getByText("Borrador de lista guardado.").waitFor();
    assert.equal(writes,2);
    assert.equal((await runDraftOperation("get",{draftId:toSave,patientId:7},ctx)).saved,true);
    const toDiscard=await seed("Corona de lista ficticia");
    // La pantalla de chat cubre la aplicación. Sal de ella antes de pulsar el control manual.
    await page.getByTestId("niza-chat-open-speakdent").click();
    await page.getByTestId("budget-open-drafts").getByRole("button",{name:"Descartar",exact:true}).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Cancelar"}).click();
    assert.equal(nativeDialogs,0);
    await page.locator('[data-testid="niza-desktop-expand"]:visible, [data-testid="niza-launcher"]:visible, [data-testid="niza-phone-hands-free"]:visible').first().waitFor();
    if(await page.getByTestId("niza-desktop-expand").isVisible()) await page.getByTestId("niza-desktop-expand").click();
    await page.getByRole("button",{name:"Escribir a Niza"}).first().click();
    await send("Descártalo ahora");
    // La respuesta de la herramienta debe contener una pregunta y su token.
    for(let n=0;n<100&&!pendingDiscard;n++)await page.waitForTimeout(100);
    assert.equal(pendingDiscard?.needsVoiceConfirmation,true);
    await page.getByText(pendingDiscard.question,{exact:false}).first().waitFor();
    await send("Sí");
    await page.getByText("Borrador de lista descartado.").waitFor();
    assert.equal((await runDraftOperation("get",{draftId:toDiscard,patientId:7},ctx)).status,"discarded");
    assert.equal(writes,2);
    assert.equal(nativeDialogs,0);
    assert.deepEqual(errors,[]);
    console.log(label+" · preguntas, edición sin ventana y apertura solicitada comprobadas con servicios simulados.");
    } catch (error) {
      console.error("Diagnóstico",label,actions,errors,toolResults.slice(-8),(await page.locator("body").innerText()).slice(0,4500));
      await page.screenshot({path:resolve(out,label+"-diagnostico.png")});
      throw error;
    }
    await page.close();
  }
} finally {await browser?.close();await server.close();await draftMf.dispose();}
