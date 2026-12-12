import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {beginBudgetCreation,readPendingBudgetCreation,clearBudgetCreation} from "../lib/budget-creation-client.ts";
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
