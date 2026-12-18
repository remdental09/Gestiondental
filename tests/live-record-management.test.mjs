import test from "node:test";
import assert from "node:assert/strict";
import {planImplantChange,planPeriodontalChange,listPeriodontalReadings,planImageChange,planDocumentChange,runRecordManagement} from "../lib/live-record-management.ts";
const implant={id:8,patientId:4,tooth:"3.6",phase:"cirugia",history:[{phase:"cirugia",date:"2026-12-01"}],stageNotes:{},images:[],brand:"A",system:"",connection:"",diameter:3.8,length:7,placedOn:"2026-12-01",torque:null,isq:null,productId:null,note:"",treatmentPlan:{}};
const data={patientId:4,implants:[implant]};
const perio={patients:[{id:4}],periodontalExams:{4:[{id:9,recordedAt:"2026-12-01T15:00:00Z",teeth:{36:{sites:{V:{depth:3,margin:0,bleeding:false,suppuration:false}},mobility:"",furcation:""}}}]}};
test("etapas y notas mantienen la revisión y verifican el resultado",()=>{
 const plan=planImplantChange({patientId:4,implantId:8,operation:"stage",phase:"conexion",date:"2026-12-10"},data,"2026-12-18");
 assert.equal(plan.method,"PATCH");assert.equal(plan.body.markStage.was,null);
 assert.equal(plan.verify({implants:[{...implant,phase:"conexion",history:[...implant.history,{phase:"conexion",date:"2026-12-10"}]}]},{}),true);
 const note=planImplantChange({patientId:4,implantId:8,operation:"note",phase:"cirugia",text:"Control registrado"},data,"2026-12-18");
 assert.equal(note.body.stageNote.was,"");assert.equal(note.verify({implants:[{...implant,stageNotes:{cirugia:"Control registrado"}}]},{}),true);
 assert.equal(planImplantChange({patientId:99,implantId:8,operation:"delete"},data,"2026-12-18").ok,false);
 assert.equal(planImplantChange({patientId:4,implantId:8,operation:"stage",phase:"conexion",date:"2027-01-01"},data,"2026-12-18").ok,false);
 const update=planImplantChange({patientId:4,implantId:8,operation:"update",fields:{treatmentPlan:{plannedBrand:"Nueva"}}},
   {patientId:4,implants:[{...implant,treatmentPlan:{plannedSystem:"Sistema"}}]},"2026-12-18");
 assert.equal(update.body.treatmentPlan.plannedBrand,"Nueva");assert.equal(update.body.treatmentPlan.plannedSystem,"Sistema");
 assert.equal(planImplantChange({patientId:4,implantId:8,operation:"update",fields:{connection:"inventada"}},data,"2026-12-18").ok,false);
});
test("corrección periodontal conserva los sitios existentes y rechaza datos inferidos",()=>{
 const args={patientId:4,examId:9,toothFDI:36,operation:"update",reading:{sites:{M:{depth:4}}}};
 assert.equal(planPeriodontalChange(args,perio).ok,false);
 const plan=planPeriodontalChange({...args,reading:{mobility:"I"}},perio);
 assert.equal(plan.body.reading.sites.V.depth,3);assert.equal(plan.body.expectedReading.mobility,"");
 const fresh=structuredClone(perio);fresh.periodontalExams[4][0].teeth[36].mobility="I";
 assert.equal(plan.verify(fresh,{}),true);
 const remove=planPeriodontalChange({...args,operation:"remove"},perio);
 assert.match(remove.question,/todo este examen/);
 assert.equal(remove.verify({periodontalExams:{4:[]}},{}),true);
});
test("Niza puede identificar el examen y releer la pieza antes de corregir",async()=>{
 const list=listPeriodontalReadings({patientId:4,examId:9,toothFDI:36},perio);
 assert.equal(list.exams[0].examId,9);assert.equal(list.exams[0].reading.sites.V.depth,3);
 assert.equal(listPeriodontalReadings({patientId:5},perio).ok,false);
 const result=await runRecordManagement("manage_periodontal_reading",{patientId:4,operation:"list"},
   {request:async()=>Response.json(perio),conversation:{},current:()=>true,today:"2026-12-18"});
 assert.equal(result.exams[0].examId,9);
});
test("confirmación vinculada a la sesión y al registro revisado",async()=>{
 let saved=0, changed=false;
 const request=async(path,opts={})=>{
  if(opts.method){saved++;return Response.json({implant:{id:8}})}
  return Response.json({...data,implants:[{...implant,...(changed?{brand:"B"}:{})}]});
 };
 const deps={request,conversation:{},current:()=>true,today:"2026-12-18"};
 const args={patientId:4,implantId:8,operation:"stage",phase:"conexion",date:"2026-12-10"};
 const first=await runRecordManagement("manage_implant_record",args,deps);
 assert.equal(first.needsVoiceConfirmation,true);assert.equal(saved,0);
 changed=true;
 const second=await runRecordManagement("manage_implant_record",{...args,confirmationId:first.confirmationId},deps);
 assert.equal(second.ok,false);assert.equal(saved,0);
 const third=await runRecordManagement("manage_implant_record",{...args,confirmationId:first.confirmationId},deps);
 assert.equal(third.ok,false);assert.equal(saved,0);
});

test("imágenes clínicas conservan sus datos y protegen la trazabilidad",()=>{
 const image={id:2,patientId:4,kind:"Radiografía",tooth:36,note:"Inicial",name:"rx.pdf"};
 const args={patientId:4,imageId:2,operation:"update",metadata:{note:"Control"}};
 const plan=planImageChange(args,{clinicalImages:[image]});
 assert.deepEqual(plan.body.metadata,{kind:"Radiografía",tooth:36,note:"Control"});
 assert.equal(plan.verify({clinicalImages:[{...image,note:"Control"}]},{}),true);
 assert.equal(planImageChange({...args,patientId:5},{clinicalImages:[image]}).ok,false);
 assert.equal(planImageChange({...args,operation:"delete"},{clinicalImages:[{...image,kind:"Producto biomédico"}]}).ok,false);
 assert.equal(planImageChange({...args,metadata:{tooth:99}},{clinicalImages:[image]}).ok,false);
});

test("documentos distinguen corrección, reemplazo, borrado y anulación",()=>{
 const content=JSON.stringify({motivo:"Control",observaciones:"",vigencia:""});
 const doc={id:3,patientId:4,kind:"certificado",status:"borrador",content};
 const args={patientId:4,documentId:3,operation:"update",content:{motivo:"Control dental"}};
 const plan=planDocumentChange(args,{documents:[doc]});
 assert.equal(plan.body.draftId,3);assert.equal(plan.body.expectedContent,content);
 assert.equal(plan.verify({documents:[{...doc,content:JSON.stringify(plan.body.content)}]},{}),true);
 const issued={...doc,status:"emitido"};
 assert.equal(planDocumentChange(args,{documents:[issued]}).ok,false);
 const replacement=planDocumentChange({...args,operation:"replace"},{documents:[issued]});
 assert.equal(replacement.body.replacesId,3);
 assert.equal(planDocumentChange({...args,operation:"delete"},{documents:[issued]}).ok,false);
 const annul=planDocumentChange({...args,operation:"annul"},{documents:[issued]});
 assert.equal(annul.verify({documents:[{...issued,status:"anulado"}]},{}),true);
 const prescription={...doc,kind:"receta",content:JSON.stringify({medicamentos:JSON.stringify([{nombre:"Prueba",dosis:"Texto",via:"oral",cantidad:"1"}]),prescripcion:"",instrucciones:""})};
 assert.equal(planDocumentChange({...args,content:{medicamentos:"texto no estructurado"}},{documents:[prescription]}).ok,false);
 assert.equal(planDocumentChange({...args,content:{motivo:"x".repeat(801)}},{documents:[doc]}).ok,false);
});

test("una corrección confirmada se guarda y se relee",async()=>{
 const image={id:2,patientId:4,kind:"Radiografía",tooth:36,note:"Inicial",name:"rx.pdf"};
 let stored={...image},writes=0;
 const request=async(path,options={})=>{
  if(options.method){writes++;const body=JSON.parse(options.body);stored={...stored,...body.metadata};return Response.json({ok:true});}
  return Response.json({clinicalImages:[stored]});
 };
 const deps={request,conversation:{},current:()=>true,today:"2026-12-18"};
 const args={patientId:4,imageId:2,operation:"update",metadata:{note:"Control"}};
 const first=await runRecordManagement("manage_patient_image",args,deps);
 const result=await runRecordManagement("manage_patient_image",{...args,confirmationId:first.confirmationId},deps);
 assert.equal(result.verified,true);assert.equal(stored.note,"Control");assert.equal(writes,1);
});
