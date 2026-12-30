import test from "node:test";
import assert from "node:assert/strict";
import { editVoiceBudget,draftBudgetView,liveBudgetNames } from "../lib/live-budget.ts";
const tariff={key:"custom:42",label:"Corona ficticia",price:120000,unit:"pieza",favorite:true};
test("agrega arancel exacto con cálculo del motor, sin multiplicar por zona",()=>{
 const result=editVoiceBudget("Plan",[{label:"",amount:0}],{operation:"add",row:{tariffKey:"custom:42",quantity:1.5,teeth:[11,12,13]}},tariff);
 assert.equal(result.ok,true);assert.equal(result.items.length,1);assert.equal(result.items[0].amount,180000);assert.equal(result.items[0].customTariffId,42);
 assert.equal(draftBudgetView(1,"Plan",result.items,"revision",null).saved,false);
});
test("corrige la misma fila y conserva identificador y estado",()=>{
 const old={label:"Corona",amount:100000,itemId:"old",phase:"Fase 1",doneOn:"2026-12-01",teeth:[36]};
 const result=editVoiceBudget("Plan",[old],{operation:"update",index:0,row:{unitPrice:110000,discountAmount:1000}});
 assert.equal(result.ok,true);assert.equal(result.items.length,1);assert.equal(result.items[0].itemId,"old");assert.equal(result.items[0].doneOn,old.doneOn);assert.equal(result.items[0].amount,110000);
 assert.equal(editVoiceBudget("Plan",[old,{label:"Control",amount:1}],{operation:"remove",index:0}).ok,false);
});
test("no inventa valor ni permite claves o piezas ambiguas",()=>{
 assert.equal(editVoiceBudget("Plan",[],{operation:"add",row:{tariffKey:"custom:42"}}).ok,false);
 assert.equal(editVoiceBudget("Plan",[],{operation:"add",row:{label:"Control",teeth:[8]}}).ok,false);
 const result=editVoiceBudget("Plan",[],{operation:"add",row:{label:"Control"}});
 assert.equal(result.items[0].amount,0);
 assert.equal(liveBudgetNames.has("send_budget"),false);
});

import {readFileSync} from "node:fs";
test("las herramientas están registradas, se exigen ficha y revisión y no escriben en D1",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/live/budget-tariffs/route.ts",import.meta.url),"utf8");
 const tariffs=readFileSync(new URL("../app/voice-tariffs.ts",import.meta.url),"utf8");
 const tools=readFileSync(new URL("../lib/live-clinical.ts",import.meta.url),"utf8");
 assert.match(tools,/liveBudgetFunctions/);
 assert.match(panel,/screenRef\.current\?\.patientId!==args\.patientId/);
 // La revisión ya no vive en React: la exige el motor persistente (pruebas de comportamiento en budget-draft-engine.test.mjs).
 const engine=readFileSync(new URL("../lib/budget-draft-engine.ts",import.meta.url),"utf8");
 assert.match(engine,/String\(expected\) !== draft\.revision/);
 assert.match(page,/draftRequest\(op,body,request\)/);
 assert.match(page,/onBudgetAction=\{liveBudgetAction\}/);
 assert.match(route,/personalIdOf\(user\)/);
 assert.match(route,/loadVoiceTariffs\(owner\)/);
 assert.match(tariffs,/!hidden\.includes\(item\.code\)/);
});

import {prepareVoiceBudgetSave} from "../lib/live-budget.ts";
import {budgetVersionData,sameBudgetContents} from "../lib/budget-plans.ts";
test("guardar exige nombre, valores válidos y confirmación explícita para precios pendientes",()=>{
 const items=[{label:"Control",amount:0},{label:"",amount:0}];
 assert.equal(prepareVoiceBudgetSave("Plan",items,false).ok,false);
 const saved=prepareVoiceBudgetSave("Plan",items,true);
 assert.equal(saved.ok,true);assert.equal(saved.items.length,1);assert.equal(saved.undefinedPrices,1);
 assert.equal(prepareVoiceBudgetSave("",items,true).ok,false);
});
test("comparar plan almacenado detecta cambios concurrentes y permite asignar ID nuevo",()=>{
 const plan={title:"Plan",status:"Borrador",items:[{label:"Control",amount:1000}]};
 assert.notEqual(budgetVersionData(plan),budgetVersionData({...plan,status:"Alta"}));
 assert.notEqual(budgetVersionData(plan),budgetVersionData({...plan,items:[{label:"Control",amount:2000}]}));
 assert.equal(sameBudgetContents(plan.items,[{...plan.items[0],itemId:"abc"}]),true);
 assert.equal(sameBudgetContents(plan.items,[{label:"Control",amount:2000}]),false);
});

test("guardado por voz usa confirmación, versión de origen e idempotencia y relee el folio",()=>{
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 const migration=readFileSync(new URL("../drizzle/0065_budget_creation_request.sql",import.meta.url),"utf8");
 assert.ok(liveBudgetNames.has("save_budget_draft"));
 assert.match(panel,/askVoiceConfirmation\(item.name,callArgs,result.question\)/);
 assert.match(page,/if\(name==="save_budget_draft"&&!approved\)return \{ok:true,saved:false,question:/);
 assert.match(page,/expectedBudgetVersion:origin.version/);
 // Voz y texto guardan en el servidor con clave de operación persistente, versión de origen y relectura desde D1.
 const engine=readFileSync(new URL("../lib/budget-draft-engine.ts",import.meta.url),"utf8");
 assert.match(engine,/creationRequestId: operationId/);
 assert.match(engine,/expectedBudgetVersion: draft\.sourceVersion/);
 assert.match(engine,/const saved = await deps\.readBudget\(id\)/);
 assert.match(engine,/saved: true, verified: true/);
 assert.match(route,/input.expectedBudgetVersion !== budgetVersionData/);
 assert.match(route,/eq\(budgets.items,existing.items\)/);
 assert.match(migration,/CREATE UNIQUE INDEX.*budgets_owner_creation_request_idx/);
});

import {applyVoiceProtocol} from "../lib/live-budget.ts";
test("protocolo conserva filas originales y no copia datos clínicos",()=>{
 const previous={label:"Control anterior",amount:500,itemId:"old"};
 const row={label:"Prestación ficticia",amount:2000,quantity:2,unitPrice:1000,billingUnit:"pieza",phase:"Cirugía"};
 const result=applyVoiceProtocol([previous],[row]);
 assert.equal(result.ok,true);assert.equal(result.items[0],previous);assert.equal(result.added,1);assert.equal(result.totals.total,2500);
 assert.equal(applyVoiceProtocol([previous],[{...row,doneOn:"2026-12-01"}]).ok,false);
 assert.equal(applyVoiceProtocol([previous],[{...row,teeth:[36]}]).ok,false);
 assert.ok(liveBudgetNames.has("list_budget_protocols"));assert.ok(liveBudgetNames.has("apply_budget_protocol"));
});

import {matchesBudgetMailReview,liveBudgetDeliveryNames} from "../lib/live-budget-delivery.ts";
test("confirmación de correo vinculada al PDF, destinatario, revisión y expiración",()=>{
 const expected={id:"review",mode:"detailed",digest:"hash",issuedAt:"date",to:"ficticio@example.test",from:"clinica@example.test",requestToken:2};
 const review={...expected,expires:1000};
 assert.equal(matchesBudgetMailReview(review,expected,999),true);
 for(const change of [{id:"other"},{mode:"total"},{digest:"new"},{to:"other@example.test"},{requestToken:3}])assert.equal(matchesBudgetMailReview(review,{...expected,...change},999),false);
 assert.equal(matchesBudgetMailReview(review,expected,1000),false);
 assert.ok(liveBudgetDeliveryNames.has("send_budget_email"));
});
test("voz reutiliza PDF y envío reales, no llama a un motor alternativo",()=>{
 const dialog=readFileSync(new URL("../components/budget-print-dialog.tsx",import.meta.url),"utf8");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(dialog,/matchesBudgetMailReview\(voiceReview.current/);
 assert.match(dialog,/if\(!approved\)return \{sent:false,question:/);
 assert.match(dialog,/return sendNow\(undefined,request,args.reviewId\)/);
 assert.match(dialog,/uncertainDelivery.current=true/);
 assert.match(panel,/waitBudgetDelivery\(patientId,budgetId,current\)/);
});

import {preservesBudgetClinicalHistory} from "../lib/budget-plans.ts";
import {canUseVoiceBudgetTariffs} from "../lib/role-policy.ts";
test("historial clínico no puede transformarse en otra prestación ni perderse",()=>{
 const old={label:"Corona",amount:100000,itemId:"old",doneOn:"2026-12-01",startedOn:"2026-11-28",professional:"Dentista ficticio",teeth:[36]};
 for(const patch of [{label:"Extracción"},{teeth:[46]},{zone:"perm:arc-sup"},{tariffKey:"custom:42"}])assert.equal(editVoiceBudget("Plan",[old],{operation:"update",index:0,row:patch},patch.tariffKey?tariff:undefined).ok,false);
 assert.equal(preservesBudgetClinicalHistory([old],[{...old,doneOn:undefined}]),false);
 assert.equal(preservesBudgetClinicalHistory([old],[{...old,professional:"Otro"}]),false);
 assert.equal(preservesBudgetClinicalHistory([old],[]),false);
 assert.equal(preservesBudgetClinicalHistory([old],[{...old,amount:110000,phase:"Fase 2"}]),true);
 const legacy={...old,itemId:undefined};assert.equal(preservesBudgetClinicalHistory([legacy],[{...legacy,itemId:"assigned"}]),true);
 assert.equal(editVoiceBudget("Plan",[{...old,doneOn:undefined,status:undefined},{label:"Otro",amount:1}],{operation:"remove",index:0}).ok,false);
});
test("arancel por voz limitado a los tres roles profesionales y al propietario personal",()=>{
 for(const role of ["titular","admin","dentista"])assert.equal(canUseVoiceBudgetTariffs(role),true);
 for(const role of ["recepcion","asistente",undefined,"otro"])assert.equal(canUseVoiceBudgetTariffs(role),false);
 const route=readFileSync(new URL("../app/api/live/budget-tariffs/route.ts",import.meta.url),"utf8");assert.match(route,/canUseVoiceBudgetTariffs\(spaceRoleOf\(user\)\)/);assert.match(route,/personalIdOf\(user\)/);
});

test("edición manual conserva la versión al abrir y todas las mutaciones directas comparan el estado leído",()=>{
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 assert.match(page,/const editBudget=.*budgetVoiceOriginal.current=\{budgetId:budget.id,version:budgetVersionData\(budget\)\}/);
 assert.match(page,/action:"updateBudget"[^\n]*patientId:origin.patientId[^\n]*expectedBudgetScope:origin.scope[^\n]*expectedBudgetVersion:origin.version/);
 for(const action of ["setBudgetItemStatus","setBudgetItemDone","removeBudgetItem","setBudgetStatus","addBudgetItems"]){const i=route.indexOf('if (action === "'+action+'")');const j=route.indexOf('\n    if (action === "',i+1);const block=route.slice(i,j);assert.match(block,/eq\(budgets.items,existing.items\)/);assert.match(block,/if\(!b\)return error/);}
 for(const action of ["setBudgetItemStatus","setBudgetItemDone","removeBudgetItem","setBudgetStatus","addPayment"]){const line=page.split("\n").find(x=>x.includes('action:"'+action+'"')&&x.includes("expectedBudgetVersion"));assert.ok(line,action);}
});

test("la creación manual y de voz conservan la solicitud y el servidor recupera el folio",()=>{const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");assert.match(page,/creation=input.action==="addBudget"\|\|fromItems\?await beginBudgetCreation/);assert.match(readFileSync(new URL("../lib/budget-draft-engine.ts",import.meta.url),"utf8"),/action: "resolveBudgetCreation", patientId: draft\.patientId, creationRequestId: operationId/);assert.match(route,/db.insert\(budgetCreationRequests\).values/);assert.match(route,/const winner=await recoverCreation\(\)/);assert.match(route,/action==="resolveBudgetCreation"/);});


test("editor vincula origen inmutable y servidor rechaza cambio de espacio",()=>{
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 assert.match(page,/Object.freeze\(\{editorKey:crypto.randomUUID\(\),scope:budgetCreationScope,patientId:owner,mode,budgetId,parentId,version\}\)/);
 assert.match(page,/const owner=voicePatientId\?\?selectedId/);
 assert.match(page,/origin.scope!==budgetScopeRef.current/);
 assert.match(page,/budgetHiddenRef.current \? modalRef.current!==null : origin.patientId!==selectedIdRef.current\|\|origin.mode!==modalRef.current/);
 assert.match(page,/!patients.some\(p=>p.id===owner\)/);
 assert.match(page,/if\(selectedIdRef.current!==id\)\{parkBudgetDraft\(\)/);
 assert.match(page,/if\(budgetScopeRef.current!==scope\)\{parkBudgetDraft\(\)/);
 assert.match(readFileSync(new URL("../app/api/presupuesto/borradores/route.ts",import.meta.url),"utf8"),/expectedBudgetScope: scope/);
 assert.match(page,/beforePost\?\.\(\);\s*const response=await commandFetch\("\/api\/clinical"/);
 assert.match(route,/input.expectedBudgetScope!==actualScope/);
});

test('guardar el presupuesto por orden del profesional no pide un segundo «sí»', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(src, /result=await runBudgetSave\(/);
  const { runBudgetSave } = await import('../lib/niza-budget-save.ts');
  let writes=0;
  const result=await runBudgetSave({text:()=>"Guárdalo",supplied:{},activePatient:7,current:()=>true,confirmed:false,
    offerConfirmation:()=>{throw Error("No pide otro sí");},
    handler:(name,args,approved)=>name==="get_budget_draft"?{ok:true,patientId:7,draftId:"d1",revision:"2"}:(writes++,assert.equal(approved,true),{ok:true,saved:true,verified:true})});
  assert.equal(result.verified,true);assert.equal(writes,1);
  assert.match(src, /register_budget_payment/);
});

test("el borrador identifica cada prestación sin precio para preguntarla por voz",async()=>{
 const {draftBudgetView,editVoiceBudget,LIVE_BUDGET_INSTRUCTION}=await import('../lib/live-budget.ts');
 const rows=[{label:"Composite",amount:0},{label:"Control",amount:25000},{label:"Corona",amount:0}];
 const view=draftBudgetView(7,"Plan",rows,"rev",null);
 assert.deepEqual(view.missingPrices,[{index:0,label:"Composite"},{index:2,label:"Corona"}]);
 assert.match(LIVE_BUDGET_INSTRUCTION,/Los valores que falten se preguntan juntos, una sola vez/);
 const edited=editVoiceBudget("Plan",rows,{operation:"update",index:0,row:{unitPrice:45000}});
 assert.equal(edited.ok,true);
 assert.deepEqual(draftBudgetView(7,"Plan",edited.items,"rev2",null).missingPrices,[{index:2,label:"Corona"}]);
});
