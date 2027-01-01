import test from "node:test";
import assert from "node:assert/strict";
import {makeFinanceReport,reconcileTransfers,financeRange} from "../lib/finance-report.ts";
import {runLiveAdmin} from "../lib/live-admin.ts";
const record=(id,person,author,amount)=>({id,patient_id:person,author_id:author,author_name:author,status:"vigente",items:JSON.stringify([{label:"Control",amount,doneOn:"2026-12-05"}])});
const payment=(id,patient_id,budget_id,amount,paid_on="2026-12-05")=>({id,patient_id,budget_id,amount,method:"transferencia",paid_on});
const input={budgets:[record(1,1,"a",100000),record(2,2,"b",80000)],patients:[{id:1,name:"Paciente A"},{id:2,name:"Paciente B"}],payments:[payment(1,1,1,30000),payment(2,2,2,10000,"2026-11-20"),payment(3,2,null,5000)],movements:[{id:1,kind:"gasto",amount:5000,created_at:"2026-12-05T12:00:00Z",voided_at:null,reason:"Insumos"},{id:2,kind:"gasto",amount:999,created_at:"2026-12-05T13:00:00Z",voided_at:"2026-12-06",reason:"Anulado"}],closures:[],events:[],adjustments:[]};
const report=(scope)=>makeFinanceReport(input,"2026-12-01","2026-12-31",scope);
test("recaudación del período, deuda actual, gastos vigentes, producción y falta de atribución",()=>{
 const r=report();assert.equal(r.summary.collected,35000);assert.equal(r.summary.produced,180000);assert.equal(r.summary.totalOwed,140000);assert.equal(r.summary.expenses,5000);assert.equal(r.summary.netRecorded,30000);assert.equal(r.summary.debtorCount,2);assert.equal(r.alerts[0].kind,"pago_sin_plan");
});
test("dentista solo ve autoría propia y no gastos de clínica ni pagos sin plan",()=>{
 const r=report("a");assert.equal(r.summary.collected,30000);assert.equal(r.summary.totalOwed,70000);assert.equal(r.summary.expenses,null);assert.equal(r.payments.length,1);assert.deepEqual(r.debtors.map(x=>x.patientId),[1]);assert.equal(r.scope,"own");
});
test("cartola: coincidencia única, ambigua, no hallada, nunca conciliación definitiva",()=>{
 const r=report();const rows=[{day:"2026-12-05",amount:30000,reference:"A"},{day:"2026-12-05",amount:5000,reference:"B"},{day:"2026-12-05",amount:5000,reference:"C"},{day:"2026-12-05",amount:800,reference:"D"}];
 const out=reconcileTransfers(r.payments,rows);assert.deepEqual(out.matches.map(x=>x.status),["candidate","ambiguous","ambiguous","unmatched"]);assert.equal(out.candidateCount,1);assert.equal(out.unmatchedPayments.length,1);
});
test("fallos no producen cifras parciales",()=>{assert.throws(()=>makeFinanceReport({...input,budgets:[{...input.budgets[0],items:"invalid"}]},"2026-12-01","2026-12-31"));assert.equal(financeRange("2026-02-31","2026-12-31"),false);});
test("Niza usa cifras completas y páginas de detalle de la ruta de finanzas",async()=>{
 const r=report();const response=await runLiveAdmin("get_finance_report",{from:"2026-12-01",section:"debtors"},async url=>{assert.equal(url,"/api/finanzas?from=2026-12-01");return {ok:true,data:r};});
 assert.equal(response.done,true);assert.equal(response.summary.totalOwed,140000);assert.equal(response.count,2);assert.equal(response.nextOffset,null);
 assert.equal((await runLiveAdmin("get_finance_report",{},async()=>({ok:false,data:{}}))).done,false);
});

test("bitácora de pagos captura cambios y se revierte junto con la escritura",async()=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {readFileSync}=await import("node:fs");
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE payments(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,budget_id INTEGER,amount INTEGER,method TEXT,paid_on TEXT,concept TEXT)");
 db.exec(readFileSync(new URL("../drizzle/0080_finance_payment_audit.sql",import.meta.url),"utf8"));
 db.exec("INSERT INTO payments VALUES(1,'a',1,1,100,'efectivo','2026-12-05',''); UPDATE payments SET amount=200 WHERE id=1; BEGIN; DELETE FROM payments WHERE id=1; ROLLBACK;");
 const rows=db.prepare("SELECT action,before_amount,after_amount FROM finance_payment_audit ORDER BY id").all();
 assert.deepEqual(rows.map(r=>[r.action,r.before_amount,r.after_amount]),[["insert",null,100],["update",100,200]]);
 db.exec("DELETE FROM payments WHERE id=1");
 assert.equal(db.prepare("SELECT count(*) AS count FROM finance_payment_audit WHERE owner_id='a' AND action='delete'").get().count,1);
 assert.equal(db.prepare("SELECT count(*) AS count FROM finance_payment_audit WHERE owner_id='b'").get().count,0);
 db.close();
});

test("dashboard: cada paciente y tramo reconcilian producción, pagos, deuda y anticipos",()=>{
 const r=report();
 assert.equal(r.granularity,"week");assert.equal(r.timeline.length,5);
 for(const key of ["produced","collected"]){
   assert.equal(r.patients.reduce((sum,p)=>sum+p[key],0),r.summary[key]);
   assert.equal(r.timeline.reduce((sum,p)=>sum+p[key],0),r.summary[key]);
   for(const p of r.patients)assert.equal(p.timeline.reduce((sum,t)=>sum+t[key],0),p[key]);
 }
 assert.equal(r.patients.reduce((sum,p)=>sum+p.owed,0),r.summary.totalOwed);
 assert.equal(r.patients.reduce((sum,p)=>sum+p.advance,0),r.summary.advance);
 assert.equal(r.patients.find(p=>p.patientId===2).collected,5000);
 assert.deepEqual(report("a").patients.map(p=>p.patientId),[1]);
 assert.equal(report("a").timeline.reduce((sum,p)=>sum+p.collected,0),30000);
 const long=makeFinanceReport(input,"2026-01-01","2026-12-31");
 assert.equal(long.granularity,"month");assert.equal(long.timeline.length,12);
 assert.equal(long.timeline.at(-1).produced,180000);
 const empty=makeFinanceReport(input,"2026-12-01","2026-12-02");
 assert.equal(empty.granularity,"day");assert.equal(empty.timeline.length,2);assert.equal(empty.summary.produced,0);assert.equal(empty.summary.totalOwed,140000);
});
test("dashboard incluye paciente pagado y pago sin plan solo en ámbito autorizado",()=>{
 const r=makeFinanceReport({...input,budgets:[...input.budgets,record(3,3,"a",40000)],patients:[...input.patients,{id:3,name:"Paciente C"},{id:4,name:"Paciente D"}],payments:[...input.payments,payment(4,3,3,40000),payment(5,4,null,3000)]},"2026-12-01","2026-12-31");
 assert.equal(r.patients.find(p=>p.patientId===3).owed,0);
 assert.equal(r.patients.find(p=>p.patientId===3).collected,40000);
 assert.equal(r.patients.find(p=>p.patientId===4).collected,3000);
 assert.equal(r.debtors.some(p=>p.patientId===3),false);
});
test("quien anuló un pago ve su anulación aunque el pago ya no exista; las ajenas no",()=>{
 const adjustment=(id,actor_id,action="void")=>({id,payment_id:99,actor_id,action,reason:"Duplicado",before_json:JSON.stringify({payment:{amount:1000,method:"efectivo",paidOn:"2026-12-05"}}),after_json:JSON.stringify({payment:null}),created_at:"2026-12-05T12:00:00Z"});
 const adjustments=[adjustment("propia","a"),adjustment("ajena","b"),adjustment("correccion","a","edit")];
 assert.deepEqual(makeFinanceReport({...input,adjustments},"2026-12-01","2026-12-31","a").adjustments.map(a=>a.id),["propia"]);
 assert.equal(makeFinanceReport({...input,adjustments},"2026-12-01","2026-12-31").adjustments.length,3);
});
