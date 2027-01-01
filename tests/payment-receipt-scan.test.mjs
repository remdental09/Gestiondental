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

test("receipt promotion, duplicate photo guard, and payment insert are one transaction",()=>{
  const db=new DatabaseSync(":memory:");
  const source=read("app/api/clinical/route.ts");
  const guard=source.match(/statements\.unshift\(raw\.prepare\("([^"]+)"\)/)?.[1];
  const promote=source.match(/statements\.push\(raw\.prepare\("(UPDATE clinical_images SET kind=[^"]+)"\)/)?.[1];
  assert.ok(guard&&promote);
  try {
    db.exec("CREATE TABLE budgets(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,items TEXT); CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER NOT NULL,method TEXT,concept TEXT,paid_on TEXT,request_id TEXT,created_at TEXT,UNIQUE(owner_id,request_id)); CREATE TABLE payment_schedules(id TEXT,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,status TEXT); CREATE TABLE clinical_images(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,kind TEXT,note TEXT); INSERT INTO budgets VALUES(1,'clinic',7,'items');");
    const key="voucher-"+"a".repeat(64),key2="voucher-"+"b".repeat(64),hash="voucher-"+"c".repeat(64);
    db.prepare("INSERT INTO clinical_images VALUES(1,'clinic',7,'Comprobante de pago pendiente',?)").run(key+":"+hash);
    db.prepare("INSERT INTO clinical_images VALUES(2,'clinic',7,'Comprobante de pago pendiente',?)").run(key2+":"+hash);
    const apply=(id,request,count,paid,ack=0)=>{
      db.exec("BEGIN");
      try {
        db.prepare(guard).get("clinic",7,id,request+":"+hash,"clinic",";hash:"+hash,ack,"clinic",7,50000,"2026-12-13");
        db.prepare(BUDGET_PAYMENT_INSERT_SQL).run("clinic",7,1,"clinic",7,1,"items","clinic",7,1,count,"clinic",7,1,paid,50000,200000,paid,"clinic",7,1,"",50000,"debito","","2026-12-13",request,"2026-12-13");
        db.prepare(promote).run("clinic",request,hash,"clinic",7,id);
        db.exec("COMMIT");
      } catch(e) {db.exec("ROLLBACK");throw e;}
    };
    assert.throws(()=>apply(1,key,2,0)); // stale payment count; draft must survive rollback
    assert.equal(db.prepare("SELECT kind FROM clinical_images WHERE id=1").get().kind,"Comprobante de pago pendiente");
    apply(1,key,0,0);
    assert.equal(db.prepare("SELECT kind FROM clinical_images WHERE id=1").get().kind,"Comprobante de pago");
    assert.throws(()=>apply(2,key2,1,50000,1)); // identical image, even with explicit acknowledgement
    assert.equal(db.prepare("SELECT sum(amount) n FROM payments").get().n,50000);
    assert.equal(db.prepare("SELECT kind FROM clinical_images WHERE id=2").get().kind,"Comprobante de pago pendiente");
  } finally {db.close();}
});
test("payment scanner is a management tool, never a write action",()=>{
  assert.match(read("lib/niza-engines.ts"),/"open_payment_receipt_scanner"/);
  assert.match(read("lib/live-budget.ts"),/name:"open_payment_receipt_scanner"/);
  const page=read("app/page.tsx");
  const branch=page.split('if(name==="open_payment_receipt_scanner"){')[1].split('if(name==="prepare_budget_payment"')[0];
  assert.match(branch,/saved:false/);
  assert.doesNotMatch(branch,/addPayment|persist\(/);
});

test("receipt identity lookup uses exact strings, not D1 LIKE patterns",()=>{
 const scan=read("app/api/payment-receipts/route.ts");
 assert.match(scan,/substr\(\$\{clinicalImages.note\}, -78\)/);
 assert.match(scan,/instr\(\$\{clinicalImages.note\},/);
 assert.doesNotMatch(scan,/like\(clinicalImages.note/);
 const db=new DatabaseSync(":memory:");
 try { const suffix=";hash:voucher-"+"a".repeat(64);assert.equal(suffix.length,78);assert.equal(db.prepare("SELECT substr(?,-78)=? AS ok").get("payment:42"+suffix,suffix).ok,1);assert.equal(db.prepare("SELECT substr(?,-78)=? AS ok").get("payment:42"+suffix+"x",suffix).ok,0); } finally {db.close();}
});

test("partial receipts require explicit human verification; rejected and pending never create a draft",()=>{
 const scan=read("app/api/payment-receipts/route.ts"),server=read("app/api/clinical/route.ts"),dialog=read("components/budget-payment-dialog.tsx");
 assert.match(scan,/fields.is_receipt!==true/);
 assert.match(scan,/\["approved","unclear"\].includes\(fields.status\)/);
 assert.match(scan,/review:reviewRequired\?"required":"complete"/);
 assert.match(server,/metadata.review==="required"/);
 assert.match(server,/input.receiptReviewAcknowledged!==true/);
 assert.match(server,/reviewRequired&&metadata.amount===""/);
 assert.match(dialog,/receiptReviewAcknowledged:reviewAcknowledged/);
 assert.match(dialog,/receipt\?\.reviewRequired && !reviewAcknowledged/);
});
