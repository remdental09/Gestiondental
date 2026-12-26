import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveResumeJournal } from "../lib/live-resume-journal.ts";
import { LiveOrchestrator } from "../lib/live-orchestrator.ts";
import { classifyCallResumeAnswer } from "../lib/live-call-interruption.ts";
import { keepAwake } from "../lib/keep-awake.ts";
test("conserva datos de agenda y otros módulos, sin repetir escritura incierta",()=>{
 const j=new LiveResumeJournal();j.heard("Agenda paciente ficticio lunes 15 horas",1000);j.started("1","create_appointment",{box:"Box 2",confirmationId:"secret"},1001);
 assert.match(j.instruction(1002),/Box 2/);assert.match(j.instruction(1002),/SIN RECIBO/);assert.doesNotMatch(j.instruction(1002),/secret/);
 j.finished("1",'{"created":true}');assert.match(j.instruction(1003),/created/);assert.doesNotMatch(j.instruction(1003),/SIN RECIBO/);
 j.clear();assert.equal(j.instruction(1004),"");
});
test("la nueva sesión puede leer aunque una escritura antigua siga pendiente; no repite escritura",async()=>{
 const q=new LiveOrchestrator(),a=q.beginSession();let release;const wait=new Promise(r=>release=r);
 const old=q.enqueue(a,()=>true,async()=>{await wait});await new Promise(r=>setImmediate(r));
 q.endSession();const b=q.beginSession();let read=false;
 await q.enqueue(b,()=>true,async()=>{read=true},true);assert.equal(read,true);
 let written=false;const next=q.enqueue(b,()=>true,async()=>{written=true});await Promise.resolve();assert.equal(written,false);
 release();await Promise.all([old,next]);assert.equal(written,true);
});
test("retomar admite lenguaje natural y la negativa tiene prioridad",()=>{
 assert.equal(classifyCallResumeAnswer("Niza sí"),"resume");assert.equal(classifyCallResumeAnswer("ya, continúa"),"resume");assert.equal(classifyCallResumeAnswer("no quiero retomar"),"close");assert.equal(classifyCallResumeAnswer("no, sigue"),"close");
});
test("una respuesta corregida o ambigua no levanta la pausa de voz",()=>{
 assert.equal(classifyCallResumeAnswer("Niza, no, gracias"),"close");
 assert.equal(classifyCallResumeAnswer("Sí, pero no retomemos"),"close");
 for(const answer of ["Sí, espera", "Si no hay tiempo, sigue", "carga la agenda", ""])assert.equal(classifyCallResumeAnswer(answer),null);
 assert.equal(classifyCallResumeAnswer("Sí, retomemos"),"resume");
});
test("recupera wake lock revocado y lo libera al terminar",async()=>{
 let request=0,release=0,retry,revoked;const stop=keepAwake({visible:()=>true,onVisibility:()=>()=>{},onRetry:cb=>{retry=cb;return()=>{}},request:async()=>{request++;return {release:async()=>{release++},addEventListener:(_,cb)=>{revoked=cb}}}});
 await Promise.resolve();retry();await Promise.resolve();assert.equal(request,1);revoked();retry();await Promise.resolve();assert.equal(request,2);stop();assert.equal(release,1);
});

test("el bloqueo anterior a confirmar no autoriza llamadas encoladas; se reintenta solo el conflicto explícito de reserva",()=>{
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 assert.match(panel,/if \(recordsMissing \|\| resumeGateAtCall \|\| callResumeConfirmationPendingRef.current\)/);
 assert.match(panel,/response.status !== 409/);
 assert.match(panel,/failure\.error !== "No se pudo reservar esta conexión de voz. Vuelve a intentarlo."/);
 assert.match(panel,/response = await openSession\(\)/);
});
