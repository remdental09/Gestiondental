import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";

// Ejecuta las consultas SQL reales del servidor, no una reimplementación de sus predicados.
// SQLite aislado en memoria; no prueba el transporte D1 ni accede a datos clínicos.
const source=readFileSync(new URL("../app/pharmacology-issuance-db.ts",import.meta.url),"utf8");
const extract=(re)=>{const m=source.match(re);assert.ok(m,"No se encontró SQL de producción");return JSON.parse('"'+m[1]+'"');};
const ddl=extract(/const DDL="([^"]+)"/);
const update=extract(/const update=db\.prepare\("([^"]+)"\)/);
const replacement=extract(/const replacement=db\.prepare\("([^"]+)"\)/);
const receipt=extract(/const receipt=db\.prepare\("([^"]+)"\)/);
const now="2026-12-12T12:00:00Z";
function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec(`CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT NOT NULL,birth_date TEXT NOT NULL,allergies TEXT NOT NULL,history TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE patient_anamnesis(owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(owner_id,patient_id));
 CREATE TABLE professional_registrations(professional_id TEXT PRIMARY KEY,status TEXT NOT NULL);
 CREATE TABLE patient_documents(id INTEGER PRIMARY KEY,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,created_by TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,content TEXT NOT NULL,title TEXT NOT NULL DEFAULT 'Receta ficticia',created_by_name TEXT NOT NULL DEFAULT 'Profesional ficticio',replaces_id INTEGER,revoked_at TEXT NOT NULL DEFAULT '',revoked_reason TEXT NOT NULL DEFAULT '',issued_at TEXT NOT NULL DEFAULT '',verify_token TEXT UNIQUE,content_hash TEXT NOT NULL DEFAULT '');
 INSERT INTO patients VALUES(1,'fiction-space','1980-01-01','Niega','Sin registrar','v1');
 INSERT INTO patient_anamnesis VALUES('fiction-space',1,'{}','a1');
 INSERT INTO professional_registrations VALUES('fiction-clinician','aprobado');
 INSERT INTO patient_documents(id,owner_id,patient_id,created_by,kind,status,content) VALUES(1,'fiction-space',1,'fiction-clinician','receta','borrador','fiction-content');`);
 db.exec(ddl);
 const issue=(token="fiction-token",actor="fiction-clinician",replaces=null)=>{
  db.exec("BEGIN");
  try{
   const a=db.prepare(update).run(now,token,"fiction-hash",1,"fiction-space",1,actor,"receta","fiction-content","Receta ficticia","Profesional ficticio",replaces,1,"fiction-space","1980-01-01","Niega","Sin registrar","v1","{}","a1",actor);
   db.prepare(replacement).run(now,replaces,"fiction-space",1,1,"fiction-space",1,token);
   const b=db.prepare(receipt).run(actor,now,"fiction-fingerprint","fiction-hash","v1","v1",'{"major":0}',"fiction-reason","fiction-source",1,"fiction-space",token);
   db.exec("COMMIT");return [Number(a.changes),Number(b.changes)];
  }catch(e){db.exec("ROLLBACK");throw e;}
 };
 const state=()=>({status:db.prepare("SELECT status FROM patient_documents WHERE id=1").get().status,receipts:Number(db.prepare("SELECT COUNT(*) AS n FROM prescription_review_receipts").get().n)});
 return {db,issue,state};
}
test("SQL real: emisión y recibo juntos; segundo intento no duplica",()=>{
 const {db,issue,state}=fixture();
 try{assert.deepEqual(issue(),[1,1]);assert.deepEqual(state(),{status:"emitido",receipts:1});assert.deepEqual(issue("other-token"),[0,0]);assert.deepEqual(state(),{status:"emitido",receipts:1});}finally{db.close();}
});
for(const [label,mutation] of [
 ["edición de receta","UPDATE patient_documents SET content='otro' WHERE id=1"],
 ["cambio de alergia","UPDATE patients SET allergies='otra' WHERE id=1"],
 ["cambio de anamnesis","UPDATE patient_anamnesis SET data='{\"changed\":true}'"],
 ["alta/baja de anamnesis","DELETE FROM patient_anamnesis"],
 ["revocación de habilitación","UPDATE professional_registrations SET status='pendiente'"],
 ["cambio de espacio","UPDATE patient_documents SET owner_id='other-space'"],
 ["cambio de autor","UPDATE patient_documents SET created_by='other-author'"],
 ["cambio de título","UPDATE patient_documents SET title='otro'"],
 ["cambio del nombre del autor","UPDATE patient_documents SET created_by_name='otro'"],
 ["cambio del folio anterior","UPDATE patient_documents SET replaces_id=2"]
]){
 test("SQL real: rechaza "+label+" sin crear recibo",()=>{
  const {db,issue,state}=fixture();try{db.exec(mutation);assert.deepEqual(issue(),[0,0]);assert.deepEqual(state(),{status:"borrador",receipts:0});}finally{db.close();}
 });
}
test("SQL real: un fallo de recibo revierte la emisión en transacción",()=>{
 const {db,issue,state}=fixture();try{
  db.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON prescription_review_receipts BEGIN SELECT RAISE(ABORT,'fallo simulado'); END;");
  assert.throws(()=>issue(),/fallo simulado/);assert.deepEqual(state(),{status:"borrador",receipts:0});
 }finally{db.close();}
});

function previous(db){
 db.exec("INSERT INTO patient_documents(id,owner_id,patient_id,created_by,kind,status,content) VALUES(2,'fiction-space',1,'fiction-clinician','receta','emitido','old'); UPDATE patient_documents SET replaces_id=2 WHERE id=1");
}
const oldStatus=db=>db.prepare("SELECT status FROM patient_documents WHERE id=2").get().status;
test("SQL real: nueva receta, comprobante y reemplazo anterior",()=>{
 const {db,issue,state}=fixture();try{previous(db);assert.deepEqual(issue("new-token","fiction-clinician",2),[1,1]);assert.equal(oldStatus(db),"reemplazado");assert.deepEqual(state(),{status:"emitido",receipts:1});}finally{db.close();}
});
test("SQL real: otro profesional ya reemplazó el folio anterior",()=>{
 const {db,issue,state}=fixture();try{previous(db);db.exec("UPDATE patient_documents SET status='reemplazado' WHERE id=2");assert.deepEqual(issue("new-token","fiction-clinician",2),[0,0]);assert.deepEqual(state(),{status:"borrador",receipts:0});}finally{db.close();}
});
test("SQL real: fallo de comprobante restaura ambas recetas",()=>{
 const {db,issue,state}=fixture();try{previous(db);db.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON prescription_review_receipts BEGIN SELECT RAISE(ABORT,'fallo simulado'); END;");assert.throws(()=>issue("new-token","fiction-clinician",2));assert.deepEqual(state(),{status:"borrador",receipts:0});assert.equal(oldStatus(db),"emitido");}finally{db.close();}
});
test("SQL real: reemplazo omitido revierte la emisión por restricción NOT NULL",()=>{
 const {db,issue,state}=fixture();try{previous(db);db.exec("CREATE TRIGGER ignore_replacement BEFORE UPDATE ON patient_documents WHEN OLD.id=2 BEGIN SELECT RAISE(IGNORE); END;");assert.throws(()=>issue("new-token","fiction-clinician",2),/NOT NULL/);assert.deepEqual(state(),{status:"borrador",receipts:0});assert.equal(oldStatus(db),"emitido");}finally{db.close();}
});
test("SQL real: folio previo de otro paciente no puede invalidarse",()=>{
 const {db,issue,state}=fixture();try{previous(db);db.exec("UPDATE patient_documents SET patient_id=2 WHERE id=2");assert.deepEqual(issue("new-token","fiction-clinician",2),[0,0]);assert.equal(oldStatus(db),"emitido");assert.deepEqual(state(),{status:"borrador",receipts:0});}finally{db.close();}
});
