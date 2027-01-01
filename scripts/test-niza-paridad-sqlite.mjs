// Ejecuta la ruta real con Drizzle y SQL en memoria. Solo se sustituyen sesión y acceso a D1.
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {drizzle} from 'drizzle-orm/sqlite-proxy';
import {getTableColumns,getTableName} from 'drizzle-orm';
import * as schema from '../db/schema.ts';
const {build}=createRequire(import.meta.url)('esbuild');
const sqlite=new DatabaseSync(':memory:');
for(const table of [schema.patients,schema.payments,schema.budgets,schema.paymentScheduleAllocations,schema.paymentScheduleInstallments,schema.paymentSchedules,schema.clinicalImages]){
  const columns=Object.values(getTableColumns(table)).map(c=>'"'+c.name+'" '+c.getSQLType());
  sqlite.exec('CREATE TABLE '+getTableName(table)+' ('+columns.join(',')+')');
}
for(const file of ['0073_payment_adjustments','0080_finance_payment_audit'])sqlite.exec(readFileSync('drizzle/'+file+'.sql','utf8'));
sqlite.exec(`INSERT INTO patients(id,owner_id,name) VALUES(7,'clinic','Prueba');
INSERT INTO payments(id,owner_id,patient_id,budget_id,amount,method,concept,paid_on) VALUES
 (9,'clinic',7,NULL,1000,'efectivo','','2026-12-30'),(10,'clinic',7,NULL,1500,'efectivo','','2026-12-30');
INSERT INTO payment_allocations VALUES(1,'clinic',9,8,0,'Prueba',1000,'2026-12-30');`);
sqlite.exec(`INSERT INTO clinical_images(id,owner_id,patient_id,object_key,name,kind,note) VALUES
 (1,'clinic',7,'a','Comprobante','Comprobante de pago','payment:9;hash:voucher-a'),(2,'clinic',7,'b','Comprobante','Comprobante de pago','payment:10;hash:voucher-b');`);
const db=drizzle(async(sql,params)=>{
 const stmt=sqlite.prepare(sql);
 return {rows:stmt.all(...params).map(row=>Object.values(row))};
});
const raw={
 prepare(sql){return {bind(...args){return {
   all:()=>({results:sqlite.prepare(sql).all(...args)}),
   run:()=>sqlite.prepare(sql).run(...args),
   first:()=>sqlite.prepare(sql).get(...args)
 }}}},
 batch(items){
  sqlite.exec('BEGIN');
  try{for(const i of items)i.run();sqlite.exec('COMMIT')}
  catch(e){sqlite.exec('ROLLBACK');throw e}
 }
};
let role='dentista',actor='profesional';
const {outputFiles}=await build({entryPoints:['app/api/niza/payment-adjustments/route.ts'],bundle:true,write:false,platform:"node",format:"cjs",
  external:['cloudflare:workers','@/app/chatgpt-auth','@/db','@/db/schema','drizzle-orm']});
const mod={exports:{}};
const imports={'cloudflare:workers':{env:{DB:raw}},'@/db':{getDb:()=>db},'@/db/schema':schema,
 '@/app/chatgpt-auth':{getChatGPTUser:()=>({userId:'clinic'}),spaceRoleOf:()=>role,personalIdOf:()=>actor}};
const require=createRequire(import.meta.url);
new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,name=>imports[name]??require(name));
const post=async fields=>{
 const r=await mod.exports.POST(new Request('https://local.test/api/niza/payment-adjustments',{method:'POST',headers:{origin:'https://local.test'},body:JSON.stringify({patientId:7,paymentId:9,action:'void',reason:'Duplicado',...fields})}));
 return {status:r.status,...await r.json()};
};
role='asistente';assert.equal((await post({})).status,403);
role='dentista';assert.equal((await post({patientId:8})).status,404);
assert.equal((await post({reason:''})).status,400);
const preview=await post({});
assert.equal(preview.status,200,JSON.stringify(preview));
const commit={commit:true,confirmed:true,revision:preview.revision};
assert.equal((await post({...commit,confirmed:false})).status,400);
assert.equal((await post({...commit,reason:'Otro'})).status,409);
actor='otro';assert.equal((await post(commit)).status,409);actor='profesional';
sqlite.exec("UPDATE payments SET amount=1200 WHERE id=9");
assert.equal((await post(commit)).status,409);
sqlite.exec("UPDATE payments SET amount=1000 WHERE id=9");
sqlite.exec("CREATE TRIGGER fail BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'test'); END");
assert.equal((await post(commit)).status,409);
assert.equal(sqlite.prepare("SELECT count(*) n FROM payment_adjustments").get().n,0);
assert.equal(sqlite.prepare("SELECT count(*) n FROM payment_allocations").get().n,1);
assert.equal(sqlite.prepare("SELECT kind FROM clinical_images WHERE id=1").get().kind,'Comprobante de pago');
sqlite.exec('DROP TRIGGER fail');
const result=await post(commit);
assert.equal(result.verified,true,JSON.stringify(result));
assert.equal((await post(commit)).status,404);
assert.deepEqual(sqlite.prepare('SELECT id FROM payments').all().map(p=>p.id),[10]);
assert.equal(sqlite.prepare('SELECT count(*) n FROM payment_allocations').get().n,0);
assert.equal(sqlite.prepare("SELECT count(*) n FROM finance_payment_audit WHERE action='delete'").get().n,1);
const audit=sqlite.prepare("SELECT * FROM payment_adjustments").all();
assert.equal(audit.length,1);
assert.equal(audit[0].actor_id,actor);
assert.equal(audit[0].reason,'Duplicado');
assert.equal(JSON.parse(audit[0].before_json).payment.amount,1000);
assert.equal(JSON.parse(audit[0].after_json).payment,null);
assert.deepEqual(sqlite.prepare('SELECT kind FROM clinical_images ORDER BY id').all().map(r=>r.kind),['Comprobante de pago anulado','Comprobante de pago']);
sqlite.close();
console.log("OK revisión, rol, actor, motivo, cambios, rollback, auditoría, pago vecino, voucher y repetición");
