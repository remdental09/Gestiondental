import {loadRxSnapshot,issueReviewedRx} from "../../app/pharmacology-issuance-db";
import {screenRx,rxFingerprint} from "../../lib/pharmacology-issuance";
import {runRouteCases} from "./pharmacology-http";
const actor="fiction-clinician",space="fiction-space",date="2026-12-12",now=date+"T12:00:00Z";
const schema=[
 "CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT NOT NULL,birth_date TEXT NOT NULL,allergies TEXT NOT NULL,history TEXT NOT NULL,updated_at TEXT NOT NULL)",
 "CREATE TABLE patient_anamnesis(owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(owner_id,patient_id))",
 "CREATE TABLE professional_registrations(professional_id TEXT PRIMARY KEY,status TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',reg_sis TEXT NOT NULL DEFAULT 'FICTICIO',run TEXT NOT NULL DEFAULT 'FICTICIO',full_name TEXT NOT NULL DEFAULT 'Profesional ficticio',profession TEXT NOT NULL DEFAULT 'Cirujano Dentista',specialties TEXT NOT NULL DEFAULT '[]',issued_on TEXT NOT NULL DEFAULT '2026-12-12',validation_code TEXT NOT NULL DEFAULT 'TEST0000',file_hash TEXT NOT NULL DEFAULT '',reviewed_by TEXT NOT NULL DEFAULT '',reviewed_at TEXT NOT NULL DEFAULT '',review_note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '')",
 "CREATE TABLE patient_documents(id INTEGER PRIMARY KEY,owner_id TEXT NOT NULL,patient_id INTEGER NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,created_by TEXT NOT NULL,status TEXT NOT NULL,issued_at TEXT NOT NULL DEFAULT '',verify_token TEXT UNIQUE,content_hash TEXT NOT NULL DEFAULT '',title TEXT NOT NULL DEFAULT 'Receta ficticia',created_by_name TEXT NOT NULL DEFAULT 'Profesional ficticio',created_at TEXT NOT NULL DEFAULT '2026-12-12T12:00:00Z',revoked_at TEXT NOT NULL DEFAULT '',revoked_reason TEXT NOT NULL DEFAULT '',replaces_id INTEGER)"
];
const content=JSON.stringify({prescripcion:"Contenido ficticio: no es una indicación clínica."});
async function run(db:D1Database){
 // Nunca utilizar una base existente, ni siquiera una base staging que conserve otros datos.
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{name:string}>();
 if(tables.results.length)throw Error("Se requiere una base local temporal vacía.");
 await db.batch(schema.map(sql=>db.prepare(sql)));
 const reset=async()=>{
  // La base fue creada exclusivamente por esta ejecución.
  const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='prescription_review_receipts'").first();
  if(tables)await db.prepare("DELETE FROM prescription_review_receipts").run();
  await db.batch([
   db.prepare("DELETE FROM patient_documents"),db.prepare("DELETE FROM patient_anamnesis"),db.prepare("DELETE FROM professional_registrations"),db.prepare("DELETE FROM patients"),
   db.prepare("INSERT INTO patients VALUES(1,?,'1980-01-01','Niega','Sin registrar','v1')").bind(space),
   db.prepare("INSERT INTO patient_anamnesis VALUES(?,1,'{}','a1')").bind(space),
   db.prepare("INSERT INTO professional_registrations(professional_id,status) VALUES(?,'aprobado')").bind(actor),
   db.prepare("INSERT INTO patient_documents(id,owner_id,patient_id,kind,content,created_by,status) VALUES(1,?,1,'receta',?,?,'borrador')").bind(space,content,actor)
  ]);
 };
 const state=async()=>{
  const doc=await db.prepare("SELECT status FROM patient_documents WHERE id=1").first<{status:string}>();
  const receipt=await db.prepare("SELECT COUNT(*) AS n FROM prescription_review_receipts").first<{n:number}>();
  return {status:doc?.status,receipts:receipt?.n};
 };
 const snapshot=async()=>{const s=await loadRxSnapshot(space,1,1);if(!s)throw Error("No se cargó el borrador ficticio.");return s;};
 const decision=async(s:Awaited<ReturnType<typeof snapshot>>)=>({fingerprint:await rxFingerprint(s,date,actor),confirmed:true as const,reason:"Prueba sintética",source:"Prueba sintética"});
 const outcomes:{label:string;pass:boolean}[]=[];
 for(const [label,mutation] of [
  ["emisión",null],
  ["edición","UPDATE patient_documents SET content='otro' WHERE id=1"],
  ["alergia","UPDATE patients SET allergies='otra' WHERE id=1"],
  ["anamnesis","UPDATE patient_anamnesis SET data='changed'"],
  ["eliminar anamnesis","DELETE FROM patient_anamnesis"],
  ["habilitación","UPDATE professional_registrations SET status='pendiente'"],
  ["espacio","UPDATE patient_documents SET owner_id='fiction-other-space'"],
  ["autor","UPDATE patient_documents SET created_by='fiction-other-author'"]
 ] as const){
  await reset();const s=await snapshot(),review=screenRx(s,date),d=await decision(s);
  if(mutation)await db.prepare(mutation).run();
  const ok=await issueReviewedRx(s,actor,d,review.counts,now,"fiction-token","fiction-hash");
  const st=await state();
  outcomes.push({label,pass:mutation?!ok&&st.status==="borrador"&&st.receipts===0:ok&&st.status==="emitido"&&st.receipts===1});
  if(!mutation){
   const duplicate=await issueReviewedRx(s,actor,d,review.counts,now,"fiction-token-2","fiction-hash");
   outcomes.push({label:"duplicado",pass:!duplicate&&(await state()).receipts===1});
  }
 }
 await reset();const s=await snapshot(),review=screenRx(s,date),d=await decision(s);
 await db.prepare("CREATE TRIGGER reject_receipt BEFORE INSERT ON prescription_review_receipts BEGIN SELECT RAISE(ABORT,'fallo simulado'); END").run();
 let rejected=false;
 try{await issueReviewedRx(s,actor,d,review.counts,now,"rollback-token","fiction-hash");}catch{rejected=true;}
 const st=await state();outcomes.push({label:"rollback",pass:rejected&&st.status==="borrador"&&st.receipts===0});
 await db.prepare("DROP TRIGGER reject_receipt").run();
 outcomes.push(...await runRouteCases(db,reset,state));
 return {allPassed:outcomes.every(x=>x.pass),outcomes};
}
export default {async fetch(request:Request,env:{DB:D1Database;STAGING_SYNTHETIC_ONLY?:string}){
 const url=new URL(request.url);
 // Arnés local: no ofrecer un endpoint de pruebas ejecutables en una URL pública.
 if(env.STAGING_SYNTHETIC_ONLY!=="1"||!["localhost","127.0.0.1"].includes(url.hostname)||request.method!=="POST"||url.pathname!=="/run")return new Response("Not found",{status:404});
 try{const result=await run(env.DB);return Response.json(result,{status:result.allPassed?200:500});}
 catch(error){return Response.json({allPassed:false,error:error instanceof Error?error.message:"Falló la ejecución aislada del Worker."},{status:500});}
}};
