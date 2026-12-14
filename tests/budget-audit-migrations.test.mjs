import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {planMigrations} from "../scripts/apply-migrations.mjs";
import {BUDGET_PAYMENT_INSERT_SQL,BUDGET_SCHEDULE_GUARD_SQL} from "../lib/budget-payment-atomic.ts";
const dir=new URL("../drizzle/",import.meta.url),names=readdirSync(dir).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort();
const apply=(db,name)=>db.exec(readFileSync(new URL(name,dir),"utf8"));
function baseline(db){for(const name of names.filter(x=>x<"0065"))try{apply(db,name);}catch(e){if(!/already exists|duplicate column/.test(e.message))throw e;}}
const rows=(db,table,columns="*")=>db.prepare("SELECT "+columns+" FROM "+table+" ORDER BY 1").all().map(r=>({...r}));
const patient=(db,id,owner)=>db.prepare("INSERT INTO patients(id,owner_id,name,created_at,updated_at) VALUES(?,?,?,?,?)").run(id,owner,"Paciente ficticio","2026-12-01","2026-12-01");
const plan=(db,id,patientId,owner,items)=>db.prepare("INSERT INTO budgets(id,owner_id,patient_id,title,items,status,created_at) VALUES(?,?,?,?,?,?,?)").run(id,owner,patientId,"Plan ficticio",JSON.stringify(items),"Borrador","2026-12-01");
const legacy=[{label:"Corona 36",amount:100000,teeth:[36]},{label:"Control",amount:10000}];
test("migraciones 0065-0067 preservan planes, alternativas, abonos, cuotas, asignaciones y papelera",()=>{
 const db=new DatabaseSync(":memory:",{enableForeignKeyConstraints:false});
 try{
  baseline(db);patient(db,7,"clinic");patient(db,8,"other");
  plan(db,1,7,"clinic",legacy);plan(db,2,7,"clinic",{version:1,items:legacy,isAlternative:true,parentBudgetId:1});plan(db,3,8,"other",legacy);
  db.exec("INSERT INTO payments(id,owner_id,patient_id,budget_id,amount,method,concept,paid_on,created_at) VALUES(1,'clinic',7,1,30000,'efectivo','','2026-12-01','2026-12-01');");
  db.exec("CREATE TABLE IF NOT EXISTS payment_allocations (id INTEGER PRIMARY KEY AUTOINCREMENT,owner_id TEXT NOT NULL,payment_id INTEGER NOT NULL,budget_id INTEGER NOT NULL,item_index INTEGER NOT NULL,item_label TEXT NOT NULL,amount INTEGER NOT NULL,created_at TEXT NOT NULL); INSERT INTO payment_allocations(owner_id,payment_id,budget_id,item_index,item_label,amount,created_at) VALUES('clinic',1,1,0,'Corona 36',30000,'2026-12-01');");
  db.exec("INSERT INTO payment_schedules(id,owner_id,patient_id,budget_id,total_amount,installment_count,frequency,first_due_on,status,created_at) VALUES('s','clinic',7,1,80000,2,'monthly','2026-12-15','active','2026-12-01'); INSERT INTO payment_schedule_installments(id,owner_id,schedule_id,patient_id,budget_id,number,amount,due_on,created_at) VALUES('i','clinic','s',7,1,1,40000,'2026-12-15','2026-12-01'); INSERT INTO payment_schedule_allocations(id,owner_id,patient_id,budget_id,schedule_id,installment_id,payment_id,amount,created_at) VALUES('a','clinic',7,1,'s','i',1,30000,'2026-12-01');");
  db.exec("INSERT INTO budget_trash(owner_id,budget_id,patient_id,group_id,title,items,status,created_at,deleted_at,deleted_by) VALUES('clinic',99,7,99,'Archivado','[]','Borrador','2026-12-01','2026-12-02','ficticio');");
  const columns="id,owner_id,patient_id,title,items,status,created_at",tables=["payments","payment_allocations","payment_schedules","payment_schedule_installments","payment_schedule_allocations","budget_trash"];
  const before=rows(db,"budgets",columns),other=Object.fromEntries(tables.map(table=>[table,rows(db,table)]));
  const pending=planMigrations(names,names.filter(x=>x<"0065")).run;
  const budgetMigrations=["0065_budget_creation_request.sql","0066_budget_mail_delivery.sql","0067_budget_creation_receipts.sql"];
  // Main may acquire independent additive migrations in parallel. Require the budget order without ignoring any additional SQL.
  assert.deepEqual(pending.filter(name=>budgetMigrations.includes(name)),budgetMigrations);
  for(const name of pending){apply(db,name);if(name===budgetMigrations[0])db.prepare("UPDATE budgets SET creation_request_id=? WHERE id=3").run("previous-key");}
  assert.deepEqual(rows(db,"budgets",columns),before);for(const table of tables)assert.deepEqual(rows(db,table),other[table],table);
  assert.equal(db.prepare("SELECT count(*) n FROM budgets WHERE creation_request_id IS NULL").get().n,2);
  assert.deepEqual({...db.prepare("SELECT owner_id,patient_id,budget_id FROM budget_creation_requests WHERE request_id='previous-key'").get()},{owner_id:"other",patient_id:8,budget_id:3});
  // Old application INSERT still works after additive migrations.
  plan(db,4,7,"clinic",legacy);assert.equal(db.prepare("SELECT creation_request_id FROM budgets WHERE id=4").get().creation_request_id,null);
  assert.deepEqual(planMigrations(names,names).run,[]);
 }finally{db.close();}
});
test("durable creation receipt survives deletion and prevents a late duplicate or a cancelled request",()=>{
 const db=new DatabaseSync(":memory:",{enableForeignKeyConstraints:false});
 try{baseline(db);for(const name of names.filter(x=>x>="0065"))apply(db,name);patient(db,7,"clinic");
 const create=(id,key)=>{db.exec("BEGIN");try{plan(db,id,7,"clinic",legacy);db.prepare("UPDATE budgets SET creation_request_id=? WHERE id=?").run(key,id);db.prepare("INSERT INTO budget_creation_requests(owner_id,request_id,patient_id,budget_id,created_at) VALUES('clinic',?,7,?,'2026-12-01')").run(key,id);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}};
 create(1,"request");db.exec("DELETE FROM budgets WHERE id=1");assert.throws(()=>create(2,"request"));assert.equal(db.prepare("SELECT count(*) n FROM budgets").get().n,0);
 db.exec("INSERT INTO budget_creation_requests VALUES('clinic','cancelled',7,0,'2026-12-01')");assert.throws(()=>create(3,"cancelled"));assert.equal(db.prepare("SELECT count(*) n FROM budgets").get().n,0);create(4,"legitimate-new");assert.equal(db.prepare("SELECT count(*) n FROM budgets").get().n,1);
 }finally{db.close();}
});
test("dos conexiones con lecturas previas obsoletas no registran abonos incompatibles",()=>{
 const temp=mkdtempSync(join(tmpdir(),"budget-audit-")),file=join(temp,"test.sqlite");let a,b;
 try{a=new DatabaseSync(file,{enableForeignKeyConstraints:false});baseline(a);patient(a,7,"clinic");plan(a,1,7,"clinic",[{label:"Corona",amount:100000}]);b=new DatabaseSync(file,{enableForeignKeyConstraints:false});
 const snapA=a.prepare("SELECT items FROM budgets WHERE id=1").get().items,snapB=b.prepare("SELECT items FROM budgets WHERE id=1").get().items;
 const pay=(db,key,amount,snapshot)=>db.prepare(BUDGET_PAYMENT_INSERT_SQL).run("clinic",7,1,"clinic",7,1,snapshot,"clinic",7,1,0,"clinic",7,1,0,amount,100000,0,"clinic",7,1,"",amount,"efectivo","","2026-12-12",key,"2026-12-12");
 pay(a,"a",80000,snapA);assert.throws(()=>pay(b,"b",80000,snapB));assert.equal(b.prepare("SELECT sum(amount) n FROM payments").get().n,80000);
 const edit=b.prepare("UPDATE budgets SET items=? WHERE id=1 AND items=? AND (SELECT count(*) FROM payments WHERE owner_id='clinic' AND patient_id=7 AND budget_id=1)=0").run(JSON.stringify([{label:"Corona",amount:60000}]),snapB);assert.equal(edit.changes,0);
 }finally{b?.close();a?.close();rmSync(temp,{recursive:true,force:true});}
});
test("workflow applies migrations before deployment",()=>{const workflow=readFileSync(new URL("../.github/workflows/deploy-cloudflare-worker.yml",import.meta.url),"utf8");assert.ok(workflow.indexOf("node scripts/apply-migrations.mjs")>=0);assert.ok(workflow.indexOf("node scripts/apply-migrations.mjs")<workflow.indexOf("pnpm exec wrangler deploy"));});

test("cuotas: dos conexiones, saldo y plan activo se revalidan antes de reemplazar",()=>{
 const temp=mkdtempSync(join(tmpdir(),"budget-schedule-")),file=join(temp,"test.sqlite");let a,b;
 try{a=new DatabaseSync(file,{enableForeignKeyConstraints:false});baseline(a);patient(a,7,"clinic");plan(a,1,7,"clinic",[{label:"Corona",amount:100000}]);b=new DatabaseSync(file,{enableForeignKeyConstraints:false});
 const snapshot=a.prepare("SELECT items,title,status FROM budgets WHERE id=1").get();
 const guard=(db,count=0,paid=0,active="")=>db.prepare(BUDGET_SCHEDULE_GUARD_SQL).get("clinic",7,1,snapshot.items,snapshot.title,snapshot.status,"clinic",7,1,count,"clinic",7,1,paid,"clinic",7,1,active?1:0,"clinic",7,1,active);
 const schedule=(db,id,total)=>db.prepare("INSERT INTO payment_schedules(id,owner_id,patient_id,budget_id,total_amount,installment_count,frequency,first_due_on,status,created_at) VALUES(?,'clinic',7,1,?,2,'monthly','2026-12-15','active','2026-12-12')").run(id,total);
 schedule(a,"old",100000);assert.doesNotThrow(()=>guard(a,0,0,"old"));
 b.prepare(BUDGET_PAYMENT_INSERT_SQL).run("clinic",7,1,"clinic",7,1,snapshot.items,"clinic",7,1,0,"clinic",7,1,0,80000,100000,0,"clinic",7,1,"old",80000,"efectivo","","2026-12-12","a","2026-12-12");
 assert.throws(()=>guard(a,0,0,"old"),/overflow/);assert.doesNotThrow(()=>guard(a,1,80000,"old"));
 b.exec("UPDATE payment_schedules SET status='replaced' WHERE id='old'");schedule(b,"new",20000);assert.throws(()=>guard(a,1,80000,"old"),/overflow/);assert.doesNotThrow(()=>guard(a,1,80000,"new"));assert.equal(a.prepare("SELECT total_amount FROM payment_schedules WHERE status='active'").get().total_amount,20000);
 }finally{b?.close();a?.close();rmSync(temp,{recursive:true,force:true});}
});

test("alternativas: SQL de creación y restauración rechaza el cupo agotado, abono y padre cambiado",()=>{
 const temp=mkdtempSync(join(tmpdir(),"budget-alternative-")),file=join(temp,"test.sqlite");let a,b;
 try{a=new DatabaseSync(file,{enableForeignKeyConstraints:false});baseline(a);patient(a,7,"clinic");plan(a,1,7,"clinic",legacy);b=new DatabaseSync(file,{enableForeignKeyConstraints:false});
 const source=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 const creation=source.split("\n").find(line=>line.includes("json_type(items,'$.isAlternative')")&&line.includes("<12 THEN")).split("\x60")[1].replace(/\$\{[^}]+\}/g,"?");
 const trashSource=readFileSync(new URL("../app/budget-trash.ts",import.meta.url),"utf8");
 const restoration=trashSource.split("\n").find(line=>line.includes("json_type(items,'$.isAlternative')")&&line.includes("<=12 THEN")).split('db.prepare("')[1].split('").bind')[0];
 const parent=a.prepare("SELECT title,items,status FROM budgets WHERE id=1").get();
 const create=()=>a.prepare("SELECT "+creation).get("clinic",7,1,parent.title,parent.items,parent.status,"clinic",7,1,"clinic",7,1);
 const restore=(n=1)=>a.prepare(restoration).get("clinic",7,1,"clinic",7,1,n);
 const alternative={version:1,items:legacy,isAlternative:true,parentBudgetId:1};
 for(let i=2;i<=12;i++)plan(b,i,7,"clinic",alternative);
 assert.doesNotThrow(create);assert.doesNotThrow(()=>restore());assert.throws(()=>restore(2),/overflow/);
 plan(b,13,7,"clinic",alternative);assert.throws(create,/overflow/);assert.throws(()=>restore(),/overflow/);
 b.exec("DELETE FROM budgets WHERE id=13");b.exec("INSERT INTO payments(owner_id,patient_id,budget_id,amount,method,concept,paid_on,created_at) VALUES('clinic',7,1,1,'efectivo','','2026-12-12','2026-12-12')");assert.throws(create,/overflow/);assert.throws(()=>restore(),/overflow/);
 b.exec("DELETE FROM payments; UPDATE budgets SET title='Editado' WHERE id=1");assert.throws(create,/overflow/);
 }finally{b?.close();a?.close();rmSync(temp,{recursive:true,force:true});}
});


test("reorganizar cuotas exige saldo y plan visto y conserva historial de asignaciones",()=>{
 const source=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 const save=source.slice(source.indexOf('if (action === "savePaymentSchedule")'),source.indexOf('if (action === "addPayment")'));
 assert.ok(save.includes('input.expectedBalance !== balance'));
 assert.ok(save.includes('input.expectedActiveScheduleId !== (activeSchedules[0]?.id ?? null)'));
 assert.ok(save.indexOf('raw.prepare(BUDGET_SCHEDULE_GUARD_SQL)')<save.indexOf("UPDATE payment_schedules SET status = 'replaced'"));
 assert.ok(!save.includes('DELETE FROM payment_schedule'));
 const db=new DatabaseSync(":memory:",{enableForeignKeyConstraints:false});
 try{baseline(db);patient(db,7,"clinic");plan(db,1,7,"clinic",[{label:"Corona",amount:120000}]);
  db.exec("INSERT INTO payment_schedules(id,owner_id,patient_id,budget_id,total_amount,installment_count,frequency,first_due_on,status,created_at) VALUES('old','clinic',7,1,100000,2,'monthly','2026-12-15','active','2026-12-12'); INSERT INTO payment_schedule_installments(id,owner_id,schedule_id,patient_id,budget_id,number,amount,due_on,created_at) VALUES('i','clinic','old',7,1,1,50000,'2026-12-15','2026-12-12'); INSERT INTO payments(id,owner_id,patient_id,budget_id,amount,method,concept,paid_on,created_at) VALUES(1,'clinic',7,1,30000,'efectivo','','2026-12-12','2026-12-12'); INSERT INTO payment_schedule_allocations(id,owner_id,patient_id,budget_id,schedule_id,installment_id,payment_id,amount,created_at) VALUES('a','clinic',7,1,'old','i',1,30000,'2026-12-12');");
  const history=rows(db,"payment_schedule_allocations"),installments=rows(db,"payment_schedule_installments"),payments=rows(db,"payments");
  const snap=db.prepare("SELECT items,title,status FROM budgets WHERE id=1").get();
  db.exec("BEGIN");db.prepare(BUDGET_SCHEDULE_GUARD_SQL).get("clinic",7,1,snap.items,snap.title,snap.status,"clinic",7,1,1,"clinic",7,1,30000,"clinic",7,1,1,"clinic",7,1,"old");
  db.exec("UPDATE payment_schedules SET status='replaced' WHERE id='old'; INSERT INTO payment_schedules(id,owner_id,patient_id,budget_id,total_amount,installment_count,frequency,first_due_on,status,created_at) VALUES('new','clinic',7,1,90000,2,'monthly','2026-12-15','active','2026-12-12'); COMMIT");
  assert.deepEqual(rows(db,"payment_schedule_allocations"),history);assert.deepEqual(rows(db,"payment_schedule_installments"),installments);assert.deepEqual(rows(db,"payments"),payments);assert.equal(db.prepare("SELECT total_amount FROM payment_schedules WHERE status='active'").get().total_amount,90000);
 }finally{db.close();}
});
