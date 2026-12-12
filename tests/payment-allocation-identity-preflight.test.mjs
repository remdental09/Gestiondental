import test from "node:test";
import assert from "node:assert/strict";
import {simulateAllocationIdentity as simulate} from "../lib/payment-allocation-identity-preflight.ts";
const plan={ownerId:"fixture-a",patientId:77,budgetId:9,items:[{label:"Corona 36",itemId:"c36"},{label:"Control",itemId:"ctrl"}]};
const payment={id:1,ownerId:plan.ownerId,patientId:77,budgetId:9,amount:30000};
const a={id:1,ownerId:plan.ownerId,budgetId:9,paymentId:1,itemIndex:0,itemLabel:"Corona 36",amount:10000};
const one=(patch={},p=plan,pay=payment)=>simulate(p,[{...a,...patch}],[pay])[0];
test("preflight links only a unique exact legacy index and label with a valid stable id",()=>{
 assert.deepEqual(one(),{allocationId:1,kind:"eligible",itemId:"c36",amount:10000});
 assert.equal(one({itemIndex:1}).reason,"legacy-index-mismatch");
 assert.equal(one({itemLabel:"No existe"}).reason,"legacy-item-not-found");
 assert.equal(one({}, {...plan,items:[{label:"Corona 36"}]}).kind,"needs-item-id");
 assert.equal(one({}, {...plan,items:[{label:"Corona 36",itemId:"bad id"}]}).kind,"invalid");
});
test("homonymous items never receive an inferred historical assignment",()=>{
 const same={...plan,items:[{label:"Corona 36",itemId:"a"},{label:"Corona 36",itemId:"b"}]};
 assert.equal(one({},same).kind,"ambiguous");
 assert.equal(one({itemIndex:1},same).kind,"ambiguous");
 assert.equal(one({itemId:"b"},same).kind,"verified");
 assert.equal(one({itemId:"missing"},same).kind,"unresolved");
});
test("stable IDs do not fall back to label and require uniqueness",()=>{
 assert.equal(one({itemId:"missing"}).reason,"missing-item-id");
 assert.equal(one({itemId:"bad id"}).kind,"invalid");
 assert.equal(one({itemId:"c36",itemIndex:1,itemLabel:"Historic label"}).kind,"verified");
 const duplicate={...plan,items:[{label:"Corona 36",itemId:"c36"},{label:"Other",itemId:"c36"}]};
 assert.equal(one({},duplicate).kind,"ambiguous");
 assert.equal(one({itemId:"c36"},duplicate).kind,"ambiguous");
});
test("same numeric id in another owner, patient or budget never links",()=>{
 assert.equal(one({ownerId:"fixture-b"}).kind,"foreign");
 assert.equal(one({budgetId:10}).kind,"foreign");
 for(const patch of [{ownerId:"fixture-b"},{patientId:78},{budgetId:10},{budgetId:null}])assert.equal(one({},plan,{...payment,...patch}).kind,"foreign");
 assert.equal(simulate(plan,[a],[])[0].kind,"foreign");
});
test("invalid amounts, duplicate records and payment over-allocation cannot be migrated",()=>{
 for(const amount of [0,-1,1.5,NaN,30001])assert.equal(one({amount}).kind,"invalid");
 assert.equal(one({itemIndex:-1}).kind,"invalid");
 assert.equal(one({itemLabel:""}).kind,"invalid");
 assert.ok(simulate(plan,[a,{...a}],[payment]).every(x=>x.kind==="invalid"));
 assert.ok(simulate(plan,[a,{...a,id:2,amount:25000}],[payment]).every(x=>x.kind==="invalid"));
 assert.equal(simulate(plan,[a],[payment,{...payment}])[0].kind,"invalid");
});
test("preflight keeps source records unchanged and produces no clinical labels",()=>{
 const p=structuredClone(plan),alloc=structuredClone([a,{...a,id:2,itemIndex:1,itemLabel:"Control",amount:20000}]),pays=structuredClone([payment]);
 const original=JSON.stringify([p,alloc,pays]);const out=simulate(p,alloc,pays);
 assert.equal(JSON.stringify([p,alloc,pays]),original);
 assert.equal(out.reduce((sum,row)=>sum+row.amount,0),payment.amount);
 assert.ok(out.every(row=>row.kind==="eligible"));
 assert.doesNotMatch(JSON.stringify(out),/Corona 36|Control|fixture-a/);
});
