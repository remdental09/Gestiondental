import {test} from "node:test";
import assert from "node:assert/strict";
import {runDirectDocument,resetDirectDocument,documentDictationFields,directDocumentTarget,
 pinDocumentDraft,draftStillCurrent,dictationStillCurrent,documentSaveHint} from "../lib/live-document-direct.ts";
import {ReviewReply,withdrawsReviewSave} from "../lib/niza-review-acceptance.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {verifyDocumentWrite} from "../lib/live-document-verify.ts";

const patient={id:1,name:"",email:""};
const certificate={kind:"certificado",patientId:1,save:true,expectedRevision:1};
const version={};
const screen={patientId:1,draft:()=>({version,kind:"certificado",revision:1,current:true})};
function stored(init){const {kind,patientId,content}=JSON.parse(init.body);
 return {id:5,kind,patientId,status:"borrador",content:JSON.stringify(content)};}

// Secuencia técnica de Android del 28 de diciembre. El transporte local no sale del proceso.
test("receta directa guardada y enviada, certificado dictado en pantalla, consulta y guardado en su editor",async()=>{
 resetDirectDocument();
 const conversation={},calls=[];
 let row;
 const request=async(url,init={})=>{
   calls.push([url,init.method]);
   if(url==="/api/documentos"){row=stored(init);return Response.json({document:row});}
   if(url.startsWith("/api/documentos?"))return Response.json({documents:[row]});
   if(url==="/api/prestador")return Response.json({registration:{status:"aprobado"}});
   if(url==="/api/documentos/emitir"){Object.assign(row,{status:"emitido",verifyToken:"prueba",registration:{qrUrl:"https://example.invalid/qr"}});return Response.json({document:row});}
   if(url.startsWith("/api/documentos/enviar"))return Response.json({preview:{to:"a@example.invalid"},to:"a@example.invalid"});
   throw Error("Ruta inesperada");
 };
 const action=args=>runDirectDocument({kind:"receta",...args},{...patient,email:"a@example.invalid"},{conversation,request});
 const proposal=await action({prescripcion:"[A]"});
 const saved=await action({expectedRevision:proposal.revision,save:true,allowIncompleteDraft:true});
 assert.ok(saved.saved);
 const mailed=await action({documentId:saved.documentId,email:true});assert.ok(mailed.emailed,JSON.stringify(mailed));
 const fields=documentDictationFields("certificado",{motivo:"[B]",prescripcion:"[A]",save:true,patientId:2,email:true,documentId:8});
 assert.deepEqual(fields,{kind:"certificado",motivo:"[B]",save:false});
 assert.equal(directDocumentTarget(fields,1,1,conversation).mode,"screen");
 const pin=pinDocumentDraft(conversation,screen,1,fields.kind);
 assert.equal(pin.mode,"screen");
 await action({list:true});
 assert.equal(directDocumentTarget(certificate,1,1,conversation).mode,"screen");
 assert.ok(draftStillCurrent(pin,conversation,screen,certificate));
 for(const changed of [null,{...screen},{...screen,patientId:2}])
   assert.ok(!draftStillCurrent(pin,conversation,changed,certificate));
 for(const change of [{kind:"receta"},{patientId:2},{expectedRevision:2},{newDraft:true}])
   assert.ok(!draftStillCurrent(pin,conversation,screen,{...certificate,...change}));
 assert.equal(calls.filter(([url])=>url==="/api/documentos").length,1);
 assert.equal(calls.filter(([url,m])=>url==="/api/documentos/enviar"&&m==="POST").length,1);
 resetDirectDocument();
});

test("guardado en curso, recibo perdido o equivocado y reintento no producen otro POST",async()=>{
 for(const failure of ["red","ficha","tipo","servidor","respuesta"]){
   resetDirectDocument();
   const conversation={};
   let posts=0;
   const request=async(url,init)=>{
     posts++;const row=stored(init);
     if(failure==="red")throw Error("sin red");
     if(failure==="ficha")row.patientId++;
     if(failure==="tipo")row.kind="receta";
     if(failure==="respuesta")return Response.json({});
     return Response.json({document:row},{status:failure==="servidor"?503:200});
   };
   const action=args=>runDirectDocument(args,patient,{conversation,request});
   await action({kind:"certificado",motivo:"[B]",vigencia:"[C]",observaciones:"[D]"});
   const first=action(certificate);
   assert.equal((await action(certificate)).reason,"doc_busy");
   const result=await first;
   assert.equal(result.reason,"doc_unknown");
   assert.equal((await action(certificate)).reason,"doc_unknown");
   let reads=0;
   await verifyDocumentWrite(certificate,JSON.stringify(result),1,async()=>{reads++;});
   assert.equal(reads,0);assert.equal(posts,1);
 }
 resetDirectDocument();
});

test("dos editores coincidentes, borrador aparcado o cambio de conversación no autorizan guardar",async()=>{
 resetDirectDocument();
 const conversation={},request=async()=>assert.fail("escritura inesperada");
 const run=args=>runDirectDocument(args,patient,{conversation,request});
 await run({kind:"certificado",motivo:"[B]"});
 const pin=pinDocumentDraft(conversation,null);
 assert.equal(pin.mode,"direct");
 assert.ok(!draftStillCurrent(pin,conversation,screen,certificate));
 assert.ok(!draftStillCurrent(pin,{},null,certificate));
 await run({kind:"orden",examenes:"[C]"});
 assert.equal((await run(certificate)).reason,"doc_missing");
 assert.ok(!draftStillCurrent(pin,conversation,null,certificate));
 resetDirectDocument();
});

test("buscar el botón devuelve la propuesta, nunca la ejecuta ni reutiliza permisos",()=>{
 const hint=(name,args,id=1)=>documentSaveHint(name,args,{},screen,id,()=>({closest:()=>true}));
 for(const [name,args] of [["click",{ref:"a"}],["find_ui_element",{query:"Guardar certificado"}],["press_button",{label:"Guardar borrador",confirmationId:"otro"}]]){
   const value=hint(name,args);
   assert.equal(value.executed,false);assert.deepEqual(value.proposal,certificate);
   assert.equal(value.nextAction,"fill_clinical_document");assert.equal(hint(name,args,2),undefined);
 }
 assert.equal(hint("press_button",{label:"Guardar presupuesto"}),undefined);
 assert.equal(hint("press_button",{label:"Guardar",context:"presupuesto"}),undefined);
 assert.equal(hint("find_ui_element",{query:"Guardar"}).nextAction,"fill_clinical_document");
 assert.equal(hint("click",{ref:"a",hover:true}),undefined);
});

test("la afirmación de guardado habla del borrador ofrecido, no de otro botón, pregunta o rectificación",()=>{
 assert.equal(withdrawsReviewSave("Guarda el borrador"),false);
 for(const text of ["Bórralo","Borra el borrador","Espera, cambia el documento","No guardes el borrador","Otro borrador","¿Guarda el borrador?"])assert.ok(withdrawsReviewSave(text));
 const offered=(target="Guardar borrador")=>{
   const r=new ReviewReply();r.offered("a",4,"Voy a pulsar «"+target+"». ¿Lo hago?","click");return r;
 };
 for(const phrase of ["Sí, guárdalo","Ya, guarda el borrador por favor","Sí, guarda este borrador"]){
   const r=offered();r.hear(5,phrase);assert.ok(r.agreed("a"),phrase);
   assert.ok(!r.agreed("b"));r.hear(6,"No, espera");assert.ok(!r.agreed("a"));
 }
 for(const phrase of ["No lo guardes","Sí, pero cambia el documento","¿Guárdalo?","Guarda este borrador para otra persona",""]){
   const r=offered();r.hear(5,phrase);assert.ok(!r.agreed("a"),phrase);
 }
 const r=offered("Eliminar");r.hear(5,"Sí, guarda el borrador");assert.ok(!r.agreed("a"));
});

test("Centro de Diagnóstico distingue propuesta, motivo de rechazo y ausencia de recibo sin texto clínico",()=>{
 const rows=[],monitor=new ClinicalMonitor(event=>rows.push(event));
 const finish=(tool,v)=>{
   monitor.begin(tool,"hands",performance.now(),()=>[],undefined,{kind:"certificado",save:tool==="fill_clinical_document"})
     .finish({...v,saved:false,revision:1,message:"PRIVADO"});
   const row=rows.at(-1);assert.ok(validOperation(row));assert.ok(!JSON.stringify(row).includes("PRIVADO"));return row;
 };
 for(const shown of [true,false]){
   const event=finish("structure_document_dictation",{prepared:true,shown});
   assert.equal(event.result,"ready");assert.ok(!event.points.some(p=>p.stage==="revision"));
 }
 for(const reason of ["doc_missing","doc_conflict","doc_empty","doc_rejected","doc_unknown","doc_busy","doc_incomplete","revision"]){
   const row=finish("fill_clinical_document",{reason});
   assert.ok(row.points.some(p=>p.stage===reason),reason);
   assert.equal(row.result,reason==="doc_unknown"?"unverified":["doc_busy","doc_incomplete"].includes(reason)?"waiting":"blocked");
 }
});

test("editor manual sin lectura de voz admite dictado sin autorizar guardado ni sobrescribir cambios posteriores",()=>{
 resetDirectDocument();
 const conversation={};
 for(const revision of [0,1]){
   let version={};
   const handler={patientId:1,draft:()=>({version,kind:"certificado",revision,current:false})};
   const pin=pinDocumentDraft(conversation,handler,1,"certificado");
   const current=()=>dictationStillCurrent(pin,conversation,handler,1,"certificado");
   assert.ok(current());
   assert.ok(!draftStillCurrent(pin,conversation,handler,{...certificate,expectedRevision:revision}));
   assert.ok(!dictationStillCurrent(pin,conversation,{...handler},1,"certificado"));
   assert.ok(!dictationStillCurrent(pin,conversation,handler,2,"certificado"));
   assert.ok(!dictationStillCurrent(pin,conversation,handler,1,"receta"));
   version={};
   assert.ok(!current());
 }
});
