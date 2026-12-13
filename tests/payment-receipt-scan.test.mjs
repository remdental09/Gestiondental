import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { BUDGET_PAYMENT_INSERT_SQL } from "../lib/budget-payment-atomic.ts";

const read = path => readFileSync(new URL("../"+path, import.meta.url),"utf8");
test("receipt scanner is read-only for payments and checks the owner and budget",()=>{
  const route=read("app/api/payment-receipts/route.ts");
  assert.match(route,/eq\(budgets.ownerId,ownerId\),eq\(budgets.patientId,patientId\),eq\(budgets.id,budgetId\)/);
  assert.match(route,/fields.status !== "approved"/);
  assert.doesNotMatch(route,/insert\(payments\)/);
  assert.match(route,/eq\(payments.ownerId,ownerId\),eq\(payments.id,paymentId\)/);
  assert.match(route,/private, no-store/);
});
test("receipt is submitted through existing atomic ledger, not a second payment path",()=>{
  const dialog=read("components/budget-payment-dialog.tsx");
  const server=read("app/api/clinical/route.ts");
  assert.match(dialog,/capture="environment"/);
  assert.match(dialog,/setRequestId\(data.requestId\)/);
  assert.match(dialog,/await onSave\(\{/);
  assert.match(server,/BUCKET.head\(draft.objectKey\)/);
  assert.match(server,/statements.unshift\(raw.prepare\("SELECT CASE WHEN EXISTS \(SELECT 1 FROM clinical_images/);
  assert.match(server,/statements.push\(raw.prepare\("UPDATE clinical_images SET kind=/);
  assert.match(server,/BUDGET_PAYMENT_INSERT_SQL/);
});
test("identical receipt request cannot be applied twice or to a second budget under same owner",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE budgets(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,items TEXT); CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER NOT NULL,method TEXT,concept TEXT,paid_on TEXT,request_id TEXT,created_at TEXT,UNIQUE(owner_id,request_id)); CREATE TABLE payment_schedules(id TEXT,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,status TEXT); INSERT INTO budgets VALUES(1,'clinic',7,'items'),(2,'clinic',8,'items');");
    const key="voucher-"+"a".repeat(64);
    const add=(patient,budget,count,paid)=>db.prepare(BUDGET_PAYMENT_INSERT_SQL).run("clinic",patient,budget,"clinic",patient,budget,"items","clinic",patient,budget,count,"clinic",patient,budget,paid,50000,200000,paid,"clinic",patient,budget,"",50000,"debito","","2026-12-13",key,"2026-12-13");
    add(7,1,0,0);
    assert.throws(()=>add(7,1,1,50000));
    assert.throws(()=>add(8,2,0,0));
    assert.equal(db.prepare("SELECT sum(amount) n FROM payments").get().n,50000);
  } finally { db.close(); }
});
