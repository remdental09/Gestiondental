import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
const modulePath=process.env.BUDGET_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import("playwright");
// Mount the REAL Home. Replace only the microphone/transport component with a bridge to its actual callbacks.
const bridge={name:"test-voice-transport-only",enforce:"pre",resolveId(id){if(id==="@/components/gpt-live-panel"||id.endsWith("/components/gpt-live-panel"))return "\0budget-fixture-voice";},load(id){if(id==="\0budget-fixture-voice")return `import {useEffect} from "react"; export function GptLivePanel(props){useEffect(()=>{window.fixtureVoice=props},[props]);return null;}`;}};
// Motor real de borradores sobre D1 local (Miniflare). Cada espacio clínico es un dueño distinto del borrador.
const {runDraftOperation}=await import("../lib/budget-draft-service.ts");
const require=createRequire(import.meta.url);
const {Miniflare}=createRequire(require.resolve("wrangler"))("miniflare");
const draftMf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('x')}}",compatibilityDate:"2026-05-01",d1Databases:{DB:"identidad-"+randomUUID()}});
const draftDb=await draftMf.getD1Database("DB");
await draftDb.batch(readFileSync(new URL("../drizzle/0079_budget_drafts.sql",import.meta.url),"utf8").replace(/^--(?!>).*$/gm,"").split("--> statement-breakpoint").map(x=>x.trim()).filter(Boolean).map(x=>draftDb.prepare(x)));
const origin="http://127.0.0.1:5181";
const server=await createServer({configFile:false,plugins:[bridge,react()],css:{postcss:{plugins:[tailwindcss()]}},resolve:{alias:{"@":process.cwd()}},server:{host:"127.0.0.1",port:5181,strictPort:true}});
const out=resolve("artifacts/smart-budget-browser");
let browser;
try{
 await server.listen();await mkdir(out,{recursive:true});browser=await chromium.launch(process.env.BUDGET_CHROMIUM_PATH?{executablePath:process.env.BUDGET_CHROMIUM_PATH,args:["--no-sandbox"]}:{});
 const context=await browser.newContext({viewport:{width:1280,height:850}});
 const page=await context.newPage();page.setDefaultTimeout(35000);
 const A="a".repeat(64),B="b".repeat(64);
 let scope=A,next=100,posts=[],spaceWrites=0;
 const patient=(id,name)=>({id,name,birthDate:"1980-01-01",rut:"",phone:"",email:"",reason:"Control ficticio",status:"En tratamiento",allergies:"Sin registrar",history:"Sin registrar"});
 const patients=[patient(77,"Paciente Alfa Ficticio"),patient(78,"Paciente Beta Ficticio")];
 const old={id:9,patientId:77,title:"Folio antiguo de Alfa",items:[{label:"Control ficticio",amount:10000}],status:"Borrador",date:"12 dic 2026",isAlternative:false,parentBudgetId:null,editable:true};
 const plans={[A]:[old],[B]:[]};
 const read=()=>({viewer:{budgetCreationScope:scope,name:"Dentista ficticio",email:"dentista@example.test",registered:true,clinicName:"Clínica ficticia",spaceRole:"titular"},patients,notes:[],budgets:plans[scope],payments:[],appointments:[],calendarEvents:[],periodontalExams:{},toothStatuses:{},clinicalImages:[],pendingPatientIntakes:[]});
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname==="/api/clinical"){
   if(route.request().method()==="GET")return route.fulfill({json:read()});
   const input=route.request().postDataJSON();
   if(!["addBudget","updateBudget","addBudgetItems","resolveBudgetCreation"].includes(input.action)){console.log("POST ajeno al presupuesto, simulado:",input.action);return route.fulfill({status:403,json:{error:"Fixture aislado"}});}
   posts.push(input);
   if(input.expectedBudgetScope!==scope)return route.fulfill({status:409,json:{error:"Espacio distinto"}});
   if(input.action==="addBudget"){
    const saved={id:++next,patientId:input.patientId,title:input.title,items:input.items,status:"Borrador",date:"12 dic 2026",isAlternative:false,parentBudgetId:null,editable:true};plans[scope].push(saved);return route.fulfill({json:{budget:saved}});
   }
   return route.fulfill({status:403,json:{error:"Escritura no prevista"}});
  }
  if(url.pathname==="/api/presupuesto/borradores"){
   const {op,...rest}=route.request().postDataJSON();const space=scope;
   return route.fulfill({json:await runDraftOperation(op,rest,{db:draftDb,owner:{space,user:"dentista"},
    patient:async id=>patients.find(x=>x.id===id)??null,budgetSource:async()=>null,hasPayments:async()=>false,
    readBudget:async id=>{const b=plans[space].find(x=>x.id===id);return b?{id:b.id,patientId:b.patientId,title:b.title,items:b.items,parentBudgetId:b.parentBudgetId}:null},
    persist:async input=>{
     posts.push({...input,expectedBudgetScope:space});
     if(input.action!=="addBudget")return {status:403,body:{error:"Escritura no prevista"}};
     const saved={id:++next,patientId:input.patientId,title:input.title,items:input.items,status:"Borrador",date:"12 dic 2026",isAlternative:false,parentBudgetId:null,editable:true};
     plans[space].push(saved);return {status:201,body:{budget:saved}};
    }})});
  }
  if(url.pathname==="/api/equipo"){
   if(route.request().method()==="POST"){spaceWrites++;return route.fulfill({status:409,json:{error:"No se cambia de espacio en este fixture"}});}
   return route.fulfill({json:{entry:"clinica",email:"dentista@example.test",profileComplete:true,hasClinics:true,supportOnly:false,link:null,space:{name:"Clínica ficticia",role:"admin",roleLabel:"Administrador",inClinic:true,manage:true},spaces:[{id:"clinic-a",name:"Clínica A",current:true},{id:"clinic-b",name:"Clínica B",current:false}],invitations:[],team:{titular:"Dentista ficticio",members:[]}}});
  }
  if(url.pathname==="/api/aranceles")return route.fulfill({json:{prices:{},hidden:[],names:{},preferences:{}}});
  if(url.pathname==="/api/aranceles/custom"||url.pathname==="/api/presupuesto/protocolos")return route.fulfill({json:{items:[]}});
  if(url.pathname.startsWith("/api/"))return route.fulfill({status:403,json:{error:"Fixture aislado"}});
  return route.continue();
 });
 await page.goto(origin+"/tests/browser/smart-budget-identity.html");
 await page.waitForFunction(()=>window.fixtureVoice?.onNavigate&&window.fixtureVoice?.onBudgetAction);
 const navigate=async patientId=>{const result=await page.evaluate(patientId=>window.fixtureVoice.onNavigate({kind:"patient",patientId,tab:"presupuestos"}),patientId);assert.equal(result.shown,true,JSON.stringify(result));await page.waitForFunction(id=>window.fixtureVoice.screen.patientId===id,patientId);};
 const voice=(name,patientId,args={},approved=false)=>page.evaluate(({name,patientId,args,approved})=>window.fixtureVoice.onBudgetAction(name,{patientId,...args},undefined,approved),{name,patientId,args,approved});
 const draft=async id=>{for(let i=0;i<40;i++){const d=await voice("get_budget_draft",id);if(d.ok)return d;await page.waitForTimeout(150);}throw Error("No se abrió el borrador: "+JSON.stringify(await voice("get_budget_draft",id)));};
 const parked=page.getByTestId("parked-budget-draft");
 const resume=async()=>{await parked.getByRole("button",{name:"Volver al borrador original"}).click();await page.waitForFunction(()=>window.fixtureVoice.screen.patientId===77);return draft(77);};
 await navigate(77);
 assert.equal((await voice("open_budget_draft",77,{title:"Borrador exclusivo Alfa"})).ok,true);
 let d=await draft(77);
 assert.equal((await voice("edit_budget_draft",77,{revision:d.revision,operation:"add",row:{label:"Corona Alfa ficticia",unitPrice:100000}})).ok,true);
 for(let i=0;i<40;i++){d=await draft(77);if(d.items.some(row=>row.label==="Corona Alfa ficticia"))break;await page.waitForTimeout(150);}
 assert.ok(d.items.some(row=>row.label==="Corona Alfa ficticia"));
 // El borrador de Niza se prepara sin ventana hasta que se solicita verlo.
 assert.equal(await page.getByRole("dialog").count(),0);
 assert.equal((await voice("show_budget_draft",77)).shown,true);
 await page.getByRole("dialog").waitFor();
 const approval=await voice("save_budget_draft",77,{revision:d.revision});
 assert.ok(approval.question,JSON.stringify(approval));
 await navigate(78);
 await parked.waitFor();
 assert.equal(await page.getByPlaceholder("Plan de tratamiento").count(),0,"el borrador no aparece en B");
 assert.equal((await voice("get_budget_draft",78)).ok,false);
 assert.equal((await voice("edit_budget_draft",78,{revision:d.revision,operation:"title",title:"Contaminado"})).ok,false);
 assert.equal((await voice("save_budget_draft",78,{revision:d.revision},true)).ok,false);
 // Con borradores persistentes, B puede tener su PROPIO borrador; nunca hereda ni toca el de A.
 const other=await voice("open_budget_draft",78,{title:"Otro"});
 assert.equal(other.ok,true,JSON.stringify(other));assert.equal(other.patientId,78);assert.notEqual(other.draftId,d.draftId);
 assert.equal((await voice("save_budget_draft",78,{draftId:d.draftId,revision:d.revision},true)).ok,false,"el borrador de A no se guarda desde B");
 assert.equal((await voice("discard_budget_draft",78,{draftId:other.draftId})).discarded,true);
 assert.equal(posts.length,0);
 // El borrador de Niza vive en el servidor: cambiar de clínica ya no obliga a descartarlo (no se pide confirmar).
 let confirmText="";
 page.once("dialog",async dialog=>{confirmText=dialog.message();await dialog.dismiss();});
 await page.getByTestId("space-switcher").selectOption("clinic-b");
 await page.waitForFunction(()=>true);await page.waitForTimeout(300);
 assert.equal(confirmText,"","no se ofrece descartar un borrador que está guardado en el servidor");
 await parked.waitFor();
 const restored=await resume();
 assert.equal(restored.title,"Borrador exclusivo Alfa");assert.ok(restored.items.some(r=>r.label==="Corona Alfa ficticia"));
 assert.equal(restored.draftId,d.draftId);
 // Una revisión superada no guarda: tras otra edición, la revisión anterior queda inválida.
 const edited=await voice("edit_budget_draft",77,{revision:restored.revision,operation:"notes",notes:"Nota ficticia"});
 assert.equal(edited.ok,true,JSON.stringify(edited));assert.notEqual(edited.revision,restored.revision);
 assert.equal((await voice("save_budget_draft",77,{revision:restored.revision},true)).ok,false,"revisión anterior invalidada");
 assert.equal(posts.length,0);
 // A different clinical space with the SAME patient ID is not allowed to reinterpret a draft.
 scope=B;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));await parked.waitFor();
 assert.equal(await parked.getByRole("button",{name:"Volver al borrador original"}).isDisabled(),true);
 assert.equal((await voice("get_budget_draft",77)).ok,false);
 assert.equal((await voice("save_budget_draft",77,{revision:edited.revision},true)).ok,false);
 assert.equal(posts.length,0);
 scope=A;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await parked.getByRole("button",{name:"Volver al borrador original"}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('[data-testid="parked-budget-draft"] button')?.disabled);
 const final=await resume();assert.equal(final.title,"Borrador exclusivo Alfa");
 // Manual save after explicit return: real button, actual page save handler.
 await page.getByRole("dialog").getByRole("button",{name:"Guardar",exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('[role="dialog"]'));
 assert.equal(posts.length,1);assert.equal(posts[0].patientId,77);assert.equal(posts[0].expectedBudgetScope,A);
 assert.equal(plans[A].length,2);assert.deepEqual(plans[A][0],old);assert.equal(plans[A].filter(p=>p.patientId===78).length,0);assert.equal(plans[B].length,0);
 // Manual creation opens the same bound editor. Navigation is allowed and preserves its fields.
 await navigate(77);await page.getByRole("button",{name:"Añadir plan",exact:true}).click();
 await page.getByPlaceholder("Plan de tratamiento").fill("Manual Alfa");
 await navigate(78);await parked.waitFor();
 assert.equal((await voice("get_budget_draft",78)).ok,false);assert.equal(posts.length,1);
 const manual=await resume();assert.equal(manual.title,"Manual Alfa");
 await page.screenshot({path:resolve(out,"identidad-borrador-restaurado.png"),fullPage:true});
 // El profesional completa un editor abierto a mano y Niza guarda ese contenido exacto.
 const editor=page.getByRole("dialog");
 await editor.getByPlaceholder("Ej.: rehabilitación protésica, sellante, exodoncia…").first().fill("Control manual ficticio");
 await editor.getByLabel("Precio unitario CLP").first().fill("80000");
 const editorKey=await editor.getAttribute("data-niza-budget-editor");
 assert.ok(editorKey);
 const visible=await voice("get_visible_budget_draft",77,{editorKey});
 assert.equal(visible.ok,true,JSON.stringify(visible));
 assert.ok(visible.items.some(item=>item.label==="Control manual ficticio"&&item.amount===80000),JSON.stringify(visible));
 const viaNiza=await voice("save_budget_draft",77,{editorKey,draftId:visible.draftId,revision:visible.revision},true);
 assert.equal(viaNiza.saved,true,JSON.stringify(viaNiza));
 assert.equal(viaNiza.verified,true,JSON.stringify(viaNiza));
 assert.equal(plans[A].filter(p=>p.id===viaNiza.budgetId).length,1);
 assert.ok(plans[A].find(p=>p.id===viaNiza.budgetId).items.some(item=>item.label==="Control manual ficticio"&&item.amount===80000));
 console.log("Home real: dos pacientes, cambio de espacio, revisiones caducadas, guardado manual y folio histórico verificados; cero escrituras en B");
 await context.close();
}finally{await browser?.close();await server.close();await draftMf.dispose();}
