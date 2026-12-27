import test from "node:test";
import assert from "node:assert/strict";
import {correctsMeanwhile} from "../lib/niza-order-hold.ts";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {VoiceConfirmationTurns} from "../lib/niza-coordination.ts";
import {askVoiceConfirmation} from "../lib/live-voice-confirm.ts";
import {LiveRutGuard} from "../lib/live-rut-guard.ts";

test("la frase que sigue después de la llamada solo detiene si corrige o niega",()=>{
 const said="Guarda el recordatorio";
 for(const more of [" pero cambia la fecha"," no, espera","no, espera"," mejor el martes"," perdón, el de Ana"])
  assert.equal(correctsMeanwhile(said,said+more),true,more);
 for(const more of [""," gracias"," a las once"," para mañana"," abre un poco más la boca"])
  assert.equal(correctsMeanwhile(said,said+more),false,more);
 // Contenido dictado que llega después de la llamada.
 for(const more of [" que cambie el filtro"," que falta una placa"," llamar a Ana porque no vino"," no tiene hora"])
  assert.equal(correctsMeanwhile("Recuérdame mañana","Recuérdame mañana"+more,"create_reminder"),false,more);
 // Algo ya preparado no lleva contenido nuevo: cualquier cambio lo detiene.
 for(const more of [" y agrega otra caja"," con un cambio, corrige la dosis"])
  assert.equal(correctsMeanwhile("Guárdala","Guárdala"+more,"document_save"),true,more);
});

const asked=(name,args,question,made=args)=>{
 let turn=1,scope=1;
 const c=new VoiceConfirmationTurns(askVoiceConfirmation,()=>turn,()=>scope),r=new ReviewReply();
 const offer=c.ask(name,args,question);c.askedFor(offer.confirmationId,name,made,101);
 r.offered(offer.confirmationId,turn,question,name);
 return {c,r,offer,leave:()=>{scope++;}};
};
test("repetir la misma orden usa la pregunta ya hecha; otro dato, otra ficha u otra función no",()=>{
 const {c,offer,leave}=asked("delete_reminder",{id:7},"¿Elimino ese recordatorio?");
 assert.deepEqual(c.repeatedOrder("delete_reminder",{id:7},101),{id:7,confirmationId:offer.confirmationId});
 assert.equal(c.repeatedOrder("delete_reminder",{id:8},101),undefined);
 assert.equal(c.repeatedOrder("delete_reminder",{id:7},102),undefined);
 assert.equal(c.repeatedOrder("update_reminder",{id:7},101),undefined);
 assert.equal(c.repeatedOrder("delete_reminder",{id:7,answer:"sí"},101),undefined,"el modelo no contesta por el profesional");
 leave();assert.equal(c.repeatedOrder("delete_reminder",{id:7},101),undefined);
});
test("una operación preparada y repetida se aplica con el número de su revisión",()=>{
 const made={action:"prepare",operation:"digest_send"};
 const {c,offer}=asked("manage_clinic_operations",{action:"apply",reviewId:"r1"},"¿Envío la agenda?",made);
 assert.deepEqual(c.repeatedOrder("manage_clinic_operations",made,101),{action:"apply",reviewId:"r1",confirmationId:offer.confirmationId});
});
test("solo un «sí» claro y con palabras permite no volver a preguntar",()=>{
 const reply=heard=>{const {r,offer}=asked("delete_reminder",{id:7},"¿Elimino ese recordatorio?");if(heard===null)r.voice();else r.hear(2,heard);return r.agreed(offer.confirmationId);};
 for(const heard of ["Sí","Dale","Sí, elimínalo"])assert.equal(reply(heard),true,heard);
 for(const heard of [null,"abre un poco más la boca","no","no, déjalo","espera"])assert.equal(reply(heard),false,String(heard));
 // En un guardado en la ficha cualquier respuesta sin negativa basta con el identificador; sin él, se exige el «sí».
 const mark=asked("mark_teeth",{patientId:101},"¿Marco caries en la pieza 2.6?");
 mark.r.hear(2,"abre un poco más la boca");
 assert.equal(mark.r.agreed(mark.offer.confirmationId),false);
});
test("un presupuesto con valores por definir acepta el «sí» oído después de la pregunta",()=>{
 const question="Quedan valores por definir. ¿Confirmas guardar el presupuesto con esos valores por definir?";
 for(const [heard,ok] of [["Sí",true],["Sí, guárdalo",true],["No",false],["Ponle veinte mil",false]]){
  const {r,offer}=asked("save_budget_draft",{draftId:"d",patientId:101,revision:"r",allowUndefinedValues:true},question);
  r.hear(2,heard);assert.equal(r.agreed(offer.confirmationId),ok,heard);
 }
});
test("no se espera más si el RUT ya se oyó entero",()=>{
 const guard=new LiveRutGuard();
 assert.equal(guard.heardEnough(1,"Busca el RUT 12.345.678-5"),true);
 assert.equal(guard.heardEnough(1,"Busca el RUT 12.345"),false);
 assert.equal(guard.heardEnough(1,"678 guion 5",["RUT 12.345"]),true);
 assert.equal(guard.heardEnough(1,"Busca a Ana"),false);
});
