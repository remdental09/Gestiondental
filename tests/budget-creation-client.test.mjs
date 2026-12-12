import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {beginBudgetCreation,readPendingBudgetCreation,clearBudgetCreation,beginToothDictation,clearToothDictation} from "../lib/budget-creation-client.ts";
const store=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};};
const scope="a".repeat(64),payload={title:"Plan ficticio",items:[{label:"Corona",amount:10000}]};
test("manual y voz reusan clave al reabrir, sin almacenar datos clínicos en claro",async()=>{const s=store();const a=await beginBudgetCreation(scope,7,payload,s);const b=await beginBudgetCreation(scope,7,{...payload,items:[{...payload.items[0],itemId:"new"}]},s);assert.equal(a.id,b.id);assert.equal(readPendingBudgetCreation(scope,7,s).id,a.id);assert.doesNotMatch([...s.map.values()].join(" "),/Corona|Plan ficticio/);await assert.rejects(beginBudgetCreation(scope,7,{...payload,title:"Otro"},s));assert.notEqual((await beginBudgetCreation(scope,8,payload,s)).id,a.id);assert.notEqual((await beginBudgetCreation("b".repeat(64),7,payload,s)).id,a.id);clearBudgetCreation(scope,7,"wrong",s);assert.equal(readPendingBudgetCreation(scope,7,s).id,a.id);clearBudgetCreation(scope,7,a.id,s);assert.equal(readPendingBudgetCreation(scope,7,s),null);assert.notEqual((await beginBudgetCreation(scope,7,payload,s)).id,a.id);});

test("la creación desde prestaciones utiliza el mismo recibo que el editor y no admite escritura sin clave",()=>{
 const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 const create=route.slice(route.indexOf("const createFromItems ="),route.indexOf('if (action === "updateBudget")'));
 assert.ok(create.includes('if (action === "addBudget" || createFromItems)'));
 assert.ok(create.includes("Falta una clave segura de guardado"));
 assert.ok(create.includes("db.batch([insert,author,receipt])"));
 assert.ok(create.includes("db.batch([guard,insert,author,receipt])"));
 const secondary=route.slice(route.indexOf('if (action === "addBudgetItems")'),route.indexOf('if (action === "selectBudgetAlternative")'));
 assert.ok(!secondary.includes("db.insert(budgets)"));
});


test("dictado por pieza conserva UUID ante respuesta perdida y separa fichas, piezas y operaciones",async()=>{
 const s=store(),payload={evolution:{title:"Tratamiento ficticio",body:"Corona realizada"},performed:true};
 const a=await beginToothDictation(scope,7,36,payload,s),retry=await beginToothDictation(scope,7,36,payload,s);
 assert.equal(a.id,retry.id);assert.equal(a.key,retry.key);
 assert.notEqual((await beginToothDictation(scope,8,36,payload,s)).id,a.id);
 assert.notEqual((await beginToothDictation(scope,7,37,payload,s)).id,a.id);
 assert.notEqual((await beginToothDictation(scope,7,36,{...payload,performed:false},s)).id,a.id);
 assert.doesNotMatch([...s.map.keys(),...s.map.values()].join(" "),/Corona realizada|Tratamiento ficticio/);
 clearToothDictation(a,s);assert.notEqual((await beginToothDictation(scope,7,36,payload,s)).id,a.id);
});
test("dictado confirma el recibo antes de modificar y guarda el presupuesto con su evolución",()=>{
 const route=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 const dictation=route.slice(route.indexOf('if (action === "applyToothDictation")'),route.indexOf('if (action === "updatePatient")'));
 assert.ok(dictation.indexOf('const replay=await recoverDictation()')<dictation.indexOf('const [old] = await db.select()'));
 assert.match(dictation,/chartGuard,\s*chartWrite,\s*db.insert\(budgets\)/);
 assert.match(dictation,/creationRequestId:evolutionRequestId/);
 assert.match(dictation,/db.insert\(budgetCreationRequests\).values/);
 assert.match(dictation,/const winner=await recoverDictation\(\)/);
});


test("dictado general envía la versión del plan elegido y no sustituye un plan desaparecido por uno nuevo",()=>{
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
 assert.match(page,/editable:b.editable!==false,version:budgetVersionData\(b\)/);
 assert.match(ui,/lineTarget !== "new" && \(!selectedBudget \|\| selectedBudget.editable === false \|\| !appendVersion\)/);
 assert.match(ui,/expectedBudgetVersion: appendVersion/);
 assert.match(ui,/ok: check.ok && !lineBudgetFailed/);
});
test("dictado por pieza conserva la ficha original al actualizar el endograma y avisa si falla",()=>{
 const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
 const part=page.slice(page.indexOf("const applyToothDictation="),page.indexOf("const savePerio="));
 assert.match(part,/requestDriveBackup\(patientId\)/);
 assert.match(part,/endodontics\?patientId=\$\{patientId\}/);
 assert.match(part,/saveEndo\(applyEndoDictation\([^\n]+,patientId\)/);
 assert.match(part,/su actualización no se pudo confirmar/);
});


test("los avances del mismo dictado encadenan solo versiones confirmadas por el servidor",()=>{
 const ui=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
 assert.match(ui,/budgetVersions = new Map\(openBudgets.map/);
 assert.match(ui,/expectedBudgetVersion: expected/);
 assert.match(ui,/updated.patientId !== patientId/);
 assert.match(ui,/budgetVersions.set\(budgetId, budgetVersionData\(updated\)\)/);
 assert.match(ui,/appendVersion = target === null \? undefined : budgetVersions.get\(target\)/);
});
