import test from "node:test";
import assert from "node:assert/strict";
import { validAdminDay, reconcileAdminPlans } from "../lib/niza-admin-summary.ts";
const plans=[{id:1,title:"Principal",status:"activo",alternative:false,total:1000},{id:2,title:"Alternativa",status:"activo",alternative:true,total:1500}];
test("fechas reales y formato estricto",()=>{
 assert.equal(validAdminDay("2028-02-29"),true);
 for(const day of ["2026-02-29","2026-13-01","2026-1-01",null])assert.equal(validAdminDay(day),false);
});
test("cada folio conserva sus abonos y las alternativas no se suman",()=>{
 const r=reconcileAdminPlans(plans,[{budgetId:1,count:2,amount:700},{budgetId:null,count:1,amount:50}]);
 assert.equal(r.plans[0].balance,300);assert.equal(r.plans[1].balance,1500);
 assert.deepEqual(r.unassigned,{count:1,amount:50});assert.equal(r.plans[1].alternative,true);
 assert.equal("total" in r,false);
});
test("lectura fallida no equivale a cero",()=>{
 const r=reconcileAdminPlans([{...plans[0],total:null}],null);
 assert.equal(r.plans[0].paid,null);assert.equal(r.plans[0].balance,null);assert.equal(r.unassigned,null);
});
test("exceso y folios no encontrados quedan visibles",()=>{
 const groups=[{budgetId:1,count:1,amount:1200},{budgetId:99,count:1,amount:30}];
 const r=reconcileAdminPlans(plans,groups);
 assert.equal(r.plans[0].excess,200);assert.equal(r.plans[0].balance,0);
 assert.equal(r.unmatched[0].budgetId,99);
 assert.equal(reconcileAdminPlans(plans,groups,true).unmatched,null);
});
