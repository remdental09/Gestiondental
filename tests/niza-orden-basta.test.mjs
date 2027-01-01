import test from "node:test";
import assert from "node:assert/strict";
import {blockOrderIsEnough,chartOrderIsEnough,recordOrderIsEnough,specialtyOrderIsEnough} from "../lib/niza-direct-order.ts";
import {NizaClinicOperations,canExecuteDirectly} from "../lib/live-clinic-operations.ts";
import {runRecordManagement} from "../lib/live-record-management.ts";

const crown=[{args:{toothFDI:16,status:"Corona"}}];
test("marcar piezas vale con la orden oída, aunque venga unas frases antes",()=>{
  for(const heard of [["Marca la 16 con corona"],["Guárdala y agrega la 16 en el odontograma","Sí"],["Ponle una corona a la 16"],
    ["Pon la dieciséis con corona"],["Abre el odontograma","La 16 corona y la 36 ausente"],["¿Es la 16?","Márcala"]])
    assert.ok(chartOrderIsEnough(crown,heard),heard.join(" / "));
});
test("sin orden oída, con un «no» o si borra un hallazgo, se pregunta",()=>{
  for(const heard of [[],[""],["Abre un poco más la boca"],["Marca la 16 con corona","No, espera"],["No marques la 16"],["Haz el cambio"],["Se hizo una corona en la 16"],
    ["Registra la evolución: corona en la 16"],["Abre el odontograma"],["Deja la ficha abierta"],
    ["Marca la 16","uno","dos","tres","cuatro"]])assert.equal(chartOrderIsEnough(crown,heard),false,heard.join(" / "));
  const said=["Marca la 16"];
  for(const args of [{status:"Caries",remove:true},{status:"Sin hallazgos"},{finding:{condition:"sound"}},{finding:{condition:"not_examined"}}])
    assert.equal(chartOrderIsEnough([...crown,{args}],said),false,JSON.stringify(args));
  assert.equal(chartOrderIsEnough([],said),false);
});
test("agregar y corregir registros vale con la orden; quitar, anular y el dinero preguntan",()=>{
  for(const [name,operation] of [["manage_implant_record","stage"],["manage_patient_image","update"],["manage_clinical_document","replace"],["manage_periodontal_reading","update"]])
    assert.ok(recordOrderIsEnough(name,{operation}),name);
  for(const [name,operation] of [["manage_implant_record","delete"],["manage_implant_record","removeStage"],["manage_implant_record","unlinkImage"],["manage_patient_image","delete"],
    ["manage_clinical_document","annul"],["manage_clinical_document","delete"],["manage_periodontal_reading","remove"],["manage_patient_finance","update"],["manage_implant_record",undefined]])
    assert.equal(recordOrderIsEnough(name,{operation}),false,name+operation);
  assert.ok(specialtyOrderIsEnough("manage_specialty_record",{operation:"add_session"}));
  for(const operation of ["delete","delete_session","delete_control","delete_template","finish","reopen"])
    assert.equal(specialtyOrderIsEnough("manage_specialty_record",{operation}),false,operation);
  for(const operation of ["void_payment","edit_payment","plan_installments","save_link","send_link","update"])
    assert.equal(specialtyOrderIsEnough("manage_patient_finance",{operation}),false,operation);
});
test("bloquear una vez vale con la orden; una serie o un dato faltante pregunta",()=>{
  const block={boxName:"Box 1",day:"2030-01-10",start:"10:00",end:"11:00"};
  assert.ok(blockOrderIsEnough("create_agenda_block",{...block,repeat:"none"}));
  assert.equal(blockOrderIsEnough("create_agenda_block",{...block,repeat:"weekly",until:"2030-02-10"}),false);
  assert.equal(blockOrderIsEnough("create_agenda_block",{...block,end:""}),false);
  assert.equal(blockOrderIsEnough("remove_agenda_block",block),false);
});
test("en la clínica, precios, caja, permisos, envíos y eliminaciones siguen con su pregunta",async()=>{
  assert.ok(canExecuteDirectly("inventory_movement",{itemId:1,type:"salida",quantity:2}));
  assert.ok(canExecuteDirectly("control_create",{patientId:1,dueOn:"2030-01-10",time:"10:00",reason:"Control"}));
  assert.equal(canExecuteDirectly("control_create",{patientId:1,inventado:true}),false);
  for(const op of ["cash_open","cash_movement","cash_void","tariff_price","team_invite","team_role","digest_send","digest_update","mail_settings",
    "patient_delete","control_delete","inbox_discard","schedule_delete","payment_link"])
    assert.equal(canExecuteDirectly(op,{}),false,op);
  for(const [op,fields] of [["profile_update",{specialty:"Endodoncia"}],["clinic_update",{city:"Ciudad Ficticia"}],["professional_create",{name:"Profesional Ficticio"}],
    ["professional_update",{id:1,color:"#594775"}],["schedule_save",{boxId:1,weekdays:[1],start:"09:00",end:"13:00",blockMinutes:30}],["tariff_catalog",{code:"1",hidden:true}]]){
    assert.ok(canExecuteDirectly(op,fields),op);
    assert.equal(canExecuteDirectly(op,{...fields,inventado:true}),false,op);
  }
  let writes=0;
  const niza=new NizaClinicOperations(async(_,options)=>{if(options?.method&&options.method!=="GET")writes++;return Response.json({});});
  assert.ok((await niza.run({action:"execute",operation:"control_create",fields:{patientId:1}},()=>true)).error);
  assert.equal(writes,0);
});
const image={id:5,name:"Foto ficticia",kind:"Radiografía",tooth:null,note:"",patientId:1};
const clinic=()=>{
  let note="",writes=0;
  return {writes:()=>writes,request:async(_,options)=>{
    if(options.method&&options.method!=="GET"){writes++;note=JSON.parse(options.body).note??note;return Response.json({ok:true,image:{...image,note}});}
    return Response.json({patients:[{id:1,name:"Ficha Ficticia"}],clinicalImages:[{...image,note}]});
  }};
};
const run=(server,args,extra)=>runRecordManagement("manage_patient_image",{patientId:1,imageId:5,...args},{request:server.request,conversation:{},current:()=>true,today:"2030-01-10",...extra});
test("corregir una imagen con la orden escribe una vez y no pregunta; un «no» antes de escribir la detiene",async()=>{
  const args={operation:"update",metadata:{note:"Nota ficticia"}};
  const asks=clinic();assert.equal((await run(asks,args)).needsVoiceConfirmation,true);assert.equal(asks.writes(),0);
  const direct=clinic(),result=await run(direct,args,{direct:true});
  assert.equal(result.needsVoiceConfirmation,undefined);assert.equal(direct.writes(),1,JSON.stringify(result));
  let reads=0;const stopped=clinic();
  const out=await run(stopped,args,{direct:true,current:()=>reads++<1});
  assert.equal(stopped.writes(),0,JSON.stringify(out));
});
