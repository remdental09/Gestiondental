import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {labRequestAllowed} from "../lib/lab-policy.ts";
test("LAB only allows reviewed local operations",()=>{
  for(const path of ["/api/payment-link","/api/presupuesto/enviar","/api/documentos/enviar","/api/appointment-mail","/api/drive/connect","/api/drive/sync","/api/calendar","/mcp","/api/clinical/export","/api/importar-pacientes","/api/ingreso-paciente/publico"])for(const method of ["GET","POST","PUT","DELETE"])assert.equal(labRequestAllowed(method,path),false,method+" "+path);
  assert.equal(labRequestAllowed("POST","/api/clinical",{action:"addPayment"}),true);
  assert.equal(labRequestAllowed("POST","/api/clinical",{action:"importDriveRecords"}),false);
  assert.equal(labRequestAllowed("POST","/api/clinical",{action:"createPatient",name:"LAB Paciente Ficticio",email:"test@example.invalid"}),true);
  assert.equal(labRequestAllowed("POST","/api/clinical",{action:"createPatient",name:"Paciente Real"}),false);
  assert.equal(labRequestAllowed("POST","/api/clinical",{action:"createPatient",name:"LAB Paciente",email:"test@gmail.com"}),false);
  assert.equal(labRequestAllowed("POST","/api/live/action",{name:"create_appointment"}),false);
  assert.equal(labRequestAllowed("POST","/api/live/action",{name:"list_patient_payments"}),true);
});
test("LAB config binds only isolated resources, no external integrations or scheduled tasks",()=>{
  const cfg=JSON.parse(readFileSync(new URL("../wrangler.lab.jsonc",import.meta.url),"utf8"));
  assert.equal(cfg.name,"speakdent-lab");
  assert.equal(cfg.main,"worker-lab.ts");
  assert.equal(cfg.workers_dev,false);assert.equal(cfg.preview_urls,false);
  assert.deepEqual(cfg.d1_databases.map(d=>d.database_id),["cd4fbb57-b80c-463d-8a68-b5421aafc10d"]);
  assert.deepEqual(cfg.r2_buckets.map(b=>b.bucket_name),["speakdent-lab-attachments"]);
  for(const key of ["kv_namespaces","send_email","triggers","services","queues"])assert.equal(cfg[key],undefined);
  assert.equal(cfg.routes[0].pattern,"staging.speakdent.cl");
  const code=readFileSync(new URL("../worker-lab.ts",import.meta.url),"utf8");
  assert.match(code,/jwtVerify\(token,keys,\{issuer,audience:aud\}\)/);
  assert.match(code,/_speakdent_lab_guard/);assert.match(code,/BUCKET.head\(LAB_MARKER\)/);
  assert.doesNotMatch(code,/async scheduled\(|async email\(/);
});

test("LAB periodontal: diagnóstico y consumo privados, sin conceder administración ni envíos",()=>{
  for(const path of ["/api/live/operations","/api/live/usage","/api/live/session"])assert.ok(labRequestAllowed("POST",path));
  assert.ok(labRequestAllowed("POST","/api/live/action",{name:"save_periodontal_exam"}));
  assert.ok(labRequestAllowed("GET","/api/audio-transcription"));
  assert.ok(labRequestAllowed("GET","/perio/fluidos/b1.webp"));
  assert.ok(!labRequestAllowed("PUT","/api/live/usage"));
  assert.ok(!labRequestAllowed("POST","/api/live/voice-library"));
});

test("LAB integral privado sin acceso a audios de producción",()=>{
 assert.ok(labRequestAllowed("GET","/ensayo-integral"));
 assert.ok(!labRequestAllowed("POST","/ensayo-integral"));
 for(const method of ["GET","POST"])assert.ok(!labRequestAllowed(method,"/api/live/voice-library"));
});
