import test from "node:test";
import assert from "node:assert/strict";
import {tools} from "../lib/niza-operations.ts";
import {executionPolicy, TurnEffects, checkedReceiptData} from "../lib/niza-execution.ts";
import {voiceWithdrawal,aboutAction,declinesClinicalWrite} from "../lib/live-voice-confirm.ts";
import {coordinationScope, settledContext, explicitPdfView} from "../lib/niza-coordination.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {isBudgetDisplayRequest} from "../lib/niza-budget-presentation.ts";

function veto(name,text,args={}){
 const {tool,kind}=executionPolicy(name,args);
 return voiceWithdrawal(tool,kind,text);
}
test("catálogo de Niza: cada ruta conserva lecturas, identidad y reserva por turno",()=>{
 const names=Object.keys(tools);
 assert.ok(names.length>=162);
 for(const name of names){
   const args={patientId:17}, policy=executionPolicy(name,args);
   assert.equal(policy.tool,name,name);
   assert.equal(veto(name,"Continúa",args),false,name);
   if(policy.kind==="read"||policy.kind==="observation")assert.equal(veto(name,"No lo registres",args),false,name);
   const effects=new TurnEffects(), call={turn:4,name,args,explicitPatient:17,patient:17,stale:false};
   assert.equal(effects.reserveOrder({...call,patient:22})?.reason,"patient_mismatch",name);
   assert.equal(effects.reserveOrder({...call,stale:true})?.reason,"stale_turn",name);
   if(!["effect","draft"].includes(policy.kind)||name==="save_budget_draft")continue;
   const receipt=effects.reserveOrder(call);
   assert.equal(typeof receipt?.finish,"function",name);
   assert.equal(effects.reserveOrder(call)?.reason,"same_turn_retry",name);
   receipt.finish('{"uncertain":true}');
   assert.equal(effects.reserveOrder({...call,args:{...args,confirmationId:"other"}})?.reason,"same_turn_retry",name);
 }
 assert.equal(checkedReceiptData({saved:true,patientId:22},17).ok,false);
});
test("negativas y datos negativos con una o dos acciones",()=>{
 for(const [name,text] of [
  ["create_appointment","No agendes la cita"],["create_appointment","No quiero agendarla"],
  ["create_reminder","No crees el recordatorio"],["create_reminder","No quiero crearlo"],
  ["send_appointment_email","No se lo envíes"],["send_budget_email","No quiero enviarlo"],
  ["manage_clinic_operations","No mandes la agenda"],["register_budget_payment","No lo cobres"],
  ["fill_new_patient_form","No lo registres"],["fill_field","No lo escribas"],
  ["save_clinical_review","Sí, pero no la guardes"],["mark_teeth","No marques esa pieza"],
  ["preview_budget_pdf","No lo muestres"]
 ])assert.equal(veto(name,text),true,text);
 assert.equal(veto("prepare_budget_email","Prepara el correo del presupuesto, pero no lo envíes"),false);
 assert.equal(veto("prepare_appointment_whatsapp","Prepara el mensaje pero no lo envíes"),false);
 assert.equal(veto("send_budget_email","Prepara el correo del presupuesto, pero no lo envíes"),true);
 assert.equal(veto("print_budget","No la imprimas todavía"),true);
 assert.equal(veto("fill_clinical_document","No lo envíes",{email:true}),true);
 assert.equal(veto("create_reminder","No agendes, solo crea el recordatorio"),false);
 assert.equal(veto("create_appointment","No crees el recordatorio, solo agenda"),false);
 assert.equal(veto("save_budget_draft","Guárdalo pero no lo envíes"),false);
 for(const phrase of ["No registra correo","No tiene teléfono","Niega alergias","No sabe su RUT"])
   assert.equal(veto("fill_new_patient_form",phrase),false,phrase);
});
test("solo el turno estable conserva contexto y solo una cita exacta se separa de pantalla",()=>{
 const input={current:true,ended:true,quiet:true,fresh:false,stale:false,text:"Agenda a las diez"};
 assert.ok(settledContext(input));
 for(const delta of [{current:false},{fresh:true},{stale:true},{quiet:false},{ended:false},{text:""},{text:"No agendes"},{text:"Espera"}])
   assert.equal(settledContext({...input,...delta}),false);
 const args={day:"2027-01-01",time:"10:00",patientId:7,agendaRef:"app:1"};
 const request={name:"create_appointment",args,explicitPatient:7,finalOrder:false,settledAppointment:true};
 assert.equal(coordinationScope(request),"direct-agenda");
 for(const delta of [{explicitPatient:8},{args:{...args,time:""}},{name:"send_appointment_email"},{name:"prepare_appointment_whatsapp"}])
   assert.equal(coordinationScope({...request,...delta}),"screen");
});
test("vista parcial solo ante una orden inequívoca de mostrar PDF",()=>{
 for(const phrase of ["Muéstrame el PDF del presupuesto","Quiero ver el PDF","Previsualiza el presupuesto en PDF"]){
   assert.ok(explicitPdfView(phrase));assert.ok(isBudgetDisplayRequest(phrase,true));
 }
 for(const phrase of ["No me muestres el PDF","Muéstrame el PDF de otro paciente","Muéstrame el PDF y envíalo","PDF","Guárdalo"])
   assert.equal(explicitPdfView(phrase),false);
});

test("audio: micrófono y salida corresponden al mismo bloque aunque el callback se atrase",async t=>{
 const {attachTranscriptRecovery}=await import("../lib/niza-transcript-recovery.ts");
 const saved=globalThis.document;
 globalThis.document={addEventListener(){},removeEventListener(){}};
 t.after(()=>{if(saved)globalThis.document=saved;else delete globalThis.document});
 const stream=()=>({getAudioTracks:()=>[{enabled:true,readyState:"live"}]});
 const mic=stream(),remote=stream(),node={connect(){},disconnect(){}},processor={...node};
 const seen=[],inputs=[];
 const ctx={state:"running",createChannelMerger:n=>{assert.equal(n,2);return node;},
   createMediaStreamSource:stream=>({...node,connect(target,output,input){inputs.push([stream===mic?"mic":"remote",input]);}}),
   createScriptProcessor:(n,channels)=>{assert.equal(channels,2);return processor;},
   createGain:()=>({...node,gain:{value:0}}),close(){}};
 const stop=attachTranscriptRecovery(ctx,()=>({mic,remote,valid:true,quiet:false}),{
   interrupt(){},tick(){},frame(pcm,voice,isolated,known){seen.push([voice,isolated,known,pcm[0]]);}
 });
 try{
   assert.deepEqual(inputs,[["mic",0],["remote",1]]);
   for(const [local,out] of [[.25,.5],[.25,0],[0,.5]]){
     processor.onaudioprocess({inputBuffer:{sampleRate:16000,numberOfChannels:2,
       getChannelData:i=>new Float32Array(1024).fill(i===0?local:out)}});
   }
   assert.deepEqual(seen,[[true,false,true,8192],[true,true,true,8192],[false,false,true,0]]);
 }finally{stop();}
});

test("un «no» sobre otra cosa no anula la orden que lo acompaña",()=>{
 // La misma decisión que toma el panel para una orden directa.
 const stops=(name,text,args)=>veto(name,text,args)||name!=="fill_new_patient_form"&&
   declinesClinicalWrite(aboutAction(executionPolicy(name,args??{}).tool,text));
 for(const [name,text,args] of [
  ["create_reminder","Recuérdame mañana que no le cobres el control a Ana"],
  ["create_reminder","Recuérdame el viernes, no canceles los otros"],
  ["create_reminder","Recuérdame que Ana todavía no paga"],["create_reminder","Recuérdame revisar la lista de espera"],
  ["create_reminder","Crea un recordatorio: no agregar flúor, no hagas más preguntas"],
  ["save_budget_draft","Guárdalo, no le cambies nada"],["save_budget_draft","Guárdalo y no hagas más cambios"],
  ["save_budget_draft","Guarda el presupuesto, no lo imprimas"],["make_budget","Haz el presupuesto y guárdalo, no lo imprimas",{save:true}],
  ["save_clinical_review","Sí, guárdala, no la imprimas"],["save_clinical_review","Sí, guárdala, no le cambies nada"],
  ["create_appointment","Agenda a Ana mañana a las diez, no canceles la otra cita"],
  ["create_appointment","Agenda a Ana mañana a las diez, no cambies la de Pedro"],
  ["create_appointment","Agenda a Ana mañana a las diez, no me hagas más preguntas"],
  ["fill_new_patient_form","Ingresa a Ana Prueba, no le pongas teléfono"],["fill_new_patient_form","Ingresa a Ana Prueba, no me hagas más preguntas"],
  ["fill_clinical_document","Emite la receta, no la imprimas",{emit:true}],["manage_clinical_document","Corrige el certificado, no lo envíes"],
 ])assert.equal(stops(name,text,args),false,name+": "+text);
 for(const [name,text,args] of [
  ["create_reminder","Recuérdame llamar a Ana, no, no lo crees"],["create_reminder","Recuérdame llamar a Ana, espera"],
  // Revisión del PR 1240: un retiro seguido de más palabras sigue siendo un retiro.
  ["create_reminder","Recuérdame llamar a Ana, no lo crees, me equivoqué"],["create_reminder","Recuérdame llamar a Ana, espera un momento"],
  ["create_reminder","Recuérdame llamar a Ana, no quiero crearlo todavía, después vemos"],["create_reminder","Recuérdame llamar a Ana, no crees el recordatorio, era otra cosa"],
  ["create_appointment","Agenda a Ana mañana, no cambies la de Pedro y no agendes nada todavía"],["create_appointment","Agenda a Ana mañana, no cambies la de Pedro, espera"],
  ["create_reminder","No crees un recordatorio"],["save_budget_draft","No le cambies nada, no lo guardes"],["save_budget_draft","No, no lo imprimas"],
  ["save_budget_draft","Guárdalo. No, no lo guardes"],["save_budget_draft","Espera, no hagas nada"],["save_budget_draft","No hagas nada más"],
  ["save_clinical_review","Guárdala, no marques la pieza 15"],["edit_budget_draft","Guárdalo, no le cambies nada"],
  ["cancel_app_appointment","No la canceles"],["delete_reminder","No lo borres"],["discard_budget_draft","No lo descartes"],
  ["register_budget_payment","Guárdalo, no lo cobres"],["print_budget","Guárdalo, no lo imprimas"],["output_budget_pdf","No lo imprimas"],
  ["send_budget_email","Guárdalo, no lo envíes"],["manage_clinic_operations","No mandes la agenda"],["press_button","No lo borres"],
  ["fill_clinical_document","Guarda la receta, no la emitas",{emit:true}],["move_app_appointment","Mueve la de Ana, no cambies la de Pedro"],
  ["fill_new_patient_form","Ingresa a Ana Prueba. No, no la registres"],
 ])assert.equal(stops(name,text,args),true,name+": "+text);
});
test("la respuesta a «¿la guardo?» acepta un límite y conserva el «no»",()=>{
 const problem=(name,question,said)=>{const r=new ReviewReply();r.offered("q",3,question,name);r.hear(4,said);return r.problem("q");};
 for(const said of ["Sí, guárdala, no le cambies nada","Sí, guárdala, no la imprimas","Guárdala y no agregues nada más"])
   assert.equal(problem("save_clinical_review","¿La guardo?",said),undefined,said);
 assert.equal(problem("save_budget_draft","¿Guardo el presupuesto?","Sí, guárdalo, no le cambies nada"),undefined);
 for(const said of ["No la guardes","Guárdala, pero agrega la 15","No, no la imprimas","No la imprimas"])
   assert.ok(problem("save_clinical_review","¿La guardo?",said),said);
 assert.ok(problem("send_budget_email","¿Envío el presupuesto?","Sí, pero no lo envíes"));
 assert.ok(problem("cancel_app_appointment","¿Confirmas cancelar la cita?","No la canceles"));
});
