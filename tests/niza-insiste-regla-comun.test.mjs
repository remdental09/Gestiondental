import test from "node:test";
import assert from "node:assert/strict";
import {ReviewReply} from "../lib/niza-review-acceptance.ts";
import {declinesClinicalWrite,voiceWithdrawal} from "../lib/live-voice-confirm.ts";
// Frases de laboratorio. Cada acción que pregunta sigue la misma regla.
const actions=[
 ["send_appointment_email","¿Envío la cita de Prueba?","envíala","envíes"],["send_budget_email","¿Envío el presupuesto?","envíala","envíes"],
 ["save_clinical_review","¿La guardo?","guárdala","guardes"],["mark_teeth","¿Marco caries en la pieza 16?","márcala","marques"],
 ["create_appointment","¿Agendo la cita el martes a las 10?","agéndala","agendes"],["cancel_app_appointment","¿Anulo la cita del martes?","anúlala","anules"],
 ["remove_agenda_block","¿Desbloqueo toda la serie?","desbloquéala","desbloquees"],["discard_budget_draft","¿Descarto el borrador?","descártala","descartes"],
 ["press_button","Voy a pulsar «Eliminar». ¿Lo hago?","elimínala","elimines"],["register_budget_payment","¿Registro el pago?","regístrala","registres"],
];
const answer=(tool,question,...said)=>{const r=new ReviewReply();r.offered("x",1,question,tool);said.forEach((text,i)=>r.hear(2+i,text));return r;};
for(const [tool,question,order,subjunctive] of actions)test(tool+": un «no» junto a la orden pregunta de nuevo; un «no» claro cancela",()=>{
 const problem=(...said)=>answer(tool,question,...said).problem("x");
 for(const text of [`No, ${order}`,`Sí, pero ${order} ahora`,`No me preguntes más, ${order}`]){
  assert.equal(problem(text),"review_reply_not_affirmative",text);
  assert.equal(problem(text,"Sí"),undefined,text+" / Sí");
  assert.equal(problem(text,"No"),"review_declined",text+" / No");
  assert(!voiceWithdrawal(tool,"effect",text),text);
 }
 assert(!declinesClinicalWrite(`No, ${order}`));
 assert.equal(problem(`Sí, ${order}, no hay problema`),undefined);
 for(const text of ["No","No, gracias",`No la ${subjunctive}`,`${order}, no`,`${order}, no, espera`,`Sí, ${order}, no la ${subjunctive}`,`No quiero que la ${subjunctive}`])
  assert.equal(problem(text),"review_declined",text);
 assert(problem(`No, ${order} mañana mejor`));
});
test("un «no» al final retira el guardado, y «cómo no» lo acepta",()=>{
 for(const text of ["Guárdala, no","Sí, no","Guárdala, no, gracias"])assert.equal(answer("save_clinical_review","¿La guardo?",text).problem("x"),"review_declined",text);
 assert.equal(answer("save_clinical_review","¿La guardo?","Cómo no").problem("x"),undefined);
});
test("una corrección junto a la orden no confirma lo que se preguntó",()=>{
 for(const [tool,question,text] of [["mark_teeth","¿Marco caries en la pieza 16?","No, márcala en la 17"],["save_clinical_review","¿La guardo?","Guárdala, pero agrega que sangró"],
  ["create_appointment","¿Agendo la cita el martes a las 10?","No, agéndala el jueves"],["register_budget_payment","¿Registro el pago?","Sí, pero regístralo por 20000"]])
  assert(answer(tool,question,text).problem("x"),text);
});
test("«no quiero guardarla» y «no la guardes» siguen siendo negativas",()=>{
 for(const text of ["No quiero guardarla","No la guardes","No guardes","No me la marques","No lo hagas","Nunca lo elimines"])assert(declinesClinicalWrite(text),text);
});
