import test from "node:test";
import assert from "node:assert/strict";
import {tariffQuestion,backgroundRead} from "../lib/niza-background.ts";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";

test("aplicar el arancel no se mide como una búsqueda de precios",()=>{
 for(const s of ["Pieza ocho, dos caras según arancel","Déjala por lo que sale en el arancel","Corona según mi arancel","Usa el precio según arancel"]){
   assert.equal(tariffQuestion(s),false);
   assert.equal(backgroundRead("make_budget","{}",false,s),undefined);
 }
 for(const s of ["¿Cuánto cuesta según arancel?","Busca el arancel","Precio de profilaxis","¿Qué precio tiene la corona según arancel?","¿Me puedes indicar el valor de la corona según arancel?","¿El precio de la corona según arancel?"])assert.equal(tariffQuestion(s),true);
});
test("la misma pregunta de una pieza no crea otro permiso ni autoriza una segunda escritura",()=>{
 let turn=1;
 const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>1);
 const name="set_tooth_status",args={toothFDI:16,patientId:42,status:"demo"};
 const ask=(a=args)=>c.ask(name,a,"¿Confirmas el cambio?");
 const id=ask().confirmationId;
 assert.equal(ask().confirmationId,id);assert.equal(ask().alreadyAsked,true);
 turn++;const later=ask();assert.notEqual(later.confirmationId,id);assert.equal(later.alreadyAsked,undefined);
 const different=ask({...args,toothFDI:17});
 assert.notEqual(different.confirmationId,id);
 assert.equal(takeVoiceConfirmation(name,{...args,confirmationId:id}),false);
 turn++;
 const current=ask();
 const answer={...args,confirmationId:current.confirmationId};
 assert.equal(takeVoiceConfirmation(name,answer),true);
 assert.equal(takeVoiceConfirmation(name,answer),false);
});
