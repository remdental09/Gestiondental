import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {BUDGET_PAYMENT_INSERT_SQL,BUDGET_SCHEDULE_GUARD_SQL} from "../lib/budget-payment-atomic.ts";
import {BUDGET_DELIVERY_RESERVE_SQL} from "../lib/budget-delivery-sql.ts";

// Use the Miniflare version already pinned through Wrangler; no production bindings or credentials.
const require=createRequire(import.meta.url);
const {Miniflare}=createRequire(require.resolve("wrangler"))("miniflare");
test("D1 local: additive migrations, transactional guard rollback, receipt and delivery isolation",async()=>{
 const mf=new Miniflare({modules:true,script:"export default {fetch(){return new Response('isolated budget test')}}",compatibilityDate:"2026-05-01",d1Databases:{DB:"budget-audit-only"}});
 try{
  const db=await mf.getD1Database("DB");
  const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
  const first=(sql,...args)=>db.prepare(sql).bind(...args).first();
  const statement=(sql,...args)=>db.prepare(sql).bind(...args);
  const schema=[
   "CREATE TABLE budgets(id INTEGER PRIMARY KEY AUTOINCREMENT,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,title TEXT NOT NULL,items TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL)",
   "CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER NOT NULL,method TEXT,concept TEXT,paid_on TEXT,request_id TEXT,created_at TEXT,UNIQUE(owner_id,request_id))",
   "CREATE TABLE payment_schedules(id TEXT PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,status TEXT,total_amount INTEGER)",
   "CREATE TABLE budget_authors(owner_id TEXT,budget_id INTEGER,author_id TEXT,PRIMARY KEY(owner_id,budget_id))",
   "CREATE TABLE marker(id INTEGER PRIMARY KEY)"
  ];
  await db.batch(schema.map(sql=>db.prepare(sql)));
  const items=JSON.stringify([{label:"Corona ficticia",amount:100000}]);
  const insert="INSERT INTO budgets(owner_id,patient_id,title,items,status,created_at) VALUES(?,?,'Plan',?,'Borrador','2026-12-12')";
  await run(insert,"clinic",7,items);await run(insert,"other",8,items);
  const before=(await db.prepare("SELECT id,owner_id,patient_id,title,items,status,created_at FROM budgets ORDER BY id").all()).results;
  for(const filename of ["0065_budget_creation_request.sql","0066_budget_mail_delivery.sql","0067_budget_creation_receipts.sql"]){
   const sql=readFileSync(new URL("../drizzle/"+filename,import.meta.url),"utf8").replace(/^--.*$/gm,"");
   await db.batch(sql.split(";").map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
  }
  assert.deepEqual((await db.prepare("SELECT id,owner_id,patient_id,title,items,status,created_at FROM budgets ORDER BY id").all()).results,before);
  const pay=(key,amount,count=0,paid=0)=>statement(BUDGET_PAYMENT_INSERT_SQL,"clinic",7,1,"clinic",7,1,items,"clinic",7,1,count,"clinic",7,1,paid,amount,100000,paid,"clinic",7,1,"",amount,"efectivo","","2026-12-12",key,"2026-12-12");
  const guard=(count=0,paid=0)=>statement(BUDGET_SCHEDULE_GUARD_SQL,"clinic",7,1,items,"Plan","Borrador","clinic",7,1,count,"clinic",7,1,paid,"clinic",7,1,0,"clinic",7,1,"");
  await db.batch([guard(),statement("INSERT INTO marker VALUES(1)")]);
  const payments=await Promise.allSettled([db.batch([pay("a",80000)]),db.batch([pay("b",80000)])]);
  assert.equal(payments.filter(p=>p.status==="fulfilled").length,1);
  assert.equal((await first("SELECT SUM(amount) AS n FROM payments")).n,80000);
  await assert.rejects(db.batch([statement("INSERT INTO marker VALUES(2)"),guard(),statement("INSERT INTO payment_schedules VALUES('stale','clinic',7,1,'active',100000)")]));
  assert.equal((await first("SELECT COUNT(*) AS n FROM marker WHERE id=2")).n,0);
  assert.equal((await first("SELECT COUNT(*) AS n FROM payment_schedules")).n,0);
  await db.batch([guard(1,80000),statement("INSERT INTO payment_schedules VALUES('fresh','clinic',7,1,'active',20000)")]);
  assert.equal((await first("SELECT total_amount FROM payment_schedules")).total_amount,20000);
  const key="00000000-0000-4000-8000-000000000001";
  const create=(owner,patient)=>db.batch([
   statement("INSERT INTO budgets(owner_id,patient_id,title,items,status,created_at,creation_request_id) VALUES(?,?,'Plan',?,'Borrador','2026-12-12',?)",owner,patient,items,key),
   statement("INSERT INTO budget_authors VALUES(?,last_insert_rowid(),'dentist')",owner),
   statement("INSERT INTO budget_creation_requests SELECT owner_id,creation_request_id,patient_id,id,created_at FROM budgets WHERE owner_id=? AND creation_request_id=?",owner,key)
  ]);
  await create("clinic",7);const receipt=await first("SELECT budget_id FROM budget_creation_requests WHERE owner_id='clinic' AND request_id=?",key);
  assert.equal((await first("SELECT author_id FROM budget_authors WHERE owner_id='clinic' AND budget_id=?",receipt.budget_id)).author_id,"dentist");
  await run("DELETE FROM budgets WHERE owner_id='clinic' AND id=?",receipt.budget_id);
  await assert.rejects(create("clinic",7));
  assert.equal((await first("SELECT COUNT(*) AS n FROM budgets WHERE owner_id='clinic' AND creation_request_id=?",key)).n,0);
  await create("other",8);
  const reserve=(owner,patient,budget,receiptId)=>statement(BUDGET_DELIVERY_RESERVE_SQL,owner,patient,budget,receiptId,"doc","digest","","2026-12-12","2026-12-12",owner,budget,"","",owner,patient,budget,"doc").first();
  const deliveries=await Promise.all([reserve("clinic",7,1,"mail-a"),reserve("clinic",7,1,"mail-b")]);
  assert.equal(deliveries.filter(Boolean).length,1);
  assert.ok(await reserve("other",8,2,"mail-c"));
 }finally{await mf.dispose();}
});
