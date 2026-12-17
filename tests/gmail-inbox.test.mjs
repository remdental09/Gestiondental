import test from "node:test";
import assert from "node:assert/strict";
import {gmailClinicalQuery,clinicalAttachmentCandidate,acceptedGmailReading,inboxWindow,nextInboxWindow,gmailDecode,inboxDigest} from "../lib/gmail-inbox.ts";
import {isMedicalKind} from "../lib/report-reading.ts";
test("Gmail: no requiere remitentes preinscritos; consulta acotada por fecha y adjuntos",()=>{
 const q=gmailClinicalQuery(1000,2000);
 assert.match(q,/has:attachment/);assert.match(q,/-in:spam/);assert.match(q,/after:999 before:2000/);assert.doesNotMatch(q,/from:/);
 assert.equal(clinicalAttachmentCandidate("informe.pdf","Radiografía panorámica",""),true);
 assert.equal(clinicalAttachmentCandidate("imagen.jpg","Examen","periapical"),true);
 assert.equal(clinicalAttachmentCandidate("factura.pdf","Centro radiológico",""),false);
 assert.equal(clinicalAttachmentCandidate("vacaciones.jpg","Hola",""),false);
 assert.equal(clinicalAttachmentCandidate("certificado_médico.pdf","Documento",""),true);
});
test("Gmail: selección clínica estricta y bandejas independientes",()=>{
 const read=(tipoDocumento,extra={})=>({tipoDocumento,examen:"",centro:"",radiologo:"",paciente:"",rut:"",...extra});
 assert.equal(acceptedGmailReading(null,"application/pdf"),false);
 assert.equal(acceptedGmailReading(read("otro"),"application/pdf"),false);
 assert.equal(acceptedGmailReading(read("informe"),"application/pdf"),false);
 assert.equal(acceptedGmailReading(read("radiografia"),"image/jpeg"),true);
 assert.equal(acceptedGmailReading(read("foto"),"image/jpeg"),true);
 assert.equal(acceptedGmailReading(read("foto"),"application/pdf"),false);
 for(const kind of ["examen","pase"]){assert.equal(acceptedGmailReading(read(kind,{examen:"Documento de prueba",centro:"Centro ficticio"}),"application/pdf"),true);assert.equal(isMedicalKind(kind),true);}
 for(const kind of ["informe","radiografia","tomografia","foto"])assert.equal(isMedicalKind(kind),false);
});
test("Gmail: cursor desde consentimiento, ventanas acotadas y huella estable",async()=>{
 assert.deepEqual(inboxWindow(100,100,0,10000),{from:100,until:3700});
 assert.equal(nextInboxWindow(100,3700,100,10000),3700);
 assert.equal(nextInboxWindow(100,200,100,200),100);
 assert.equal(nextInboxWindow(1000,2000,1000,2000),1400);
 assert.equal(new TextDecoder().decode(gmailDecode("dGVzdA")),"test");
 assert.equal(await inboxDigest("test"),await inboxDigest(gmailDecode("dGVzdA")));
});
