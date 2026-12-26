import test from "node:test";
import assert from "node:assert/strict";
import {ReviewReply,reviewSaveStands,sameReviewAnswer,withdrawsReviewSave} from "../lib/niza-review-acceptance.ts";
import {TranscriptRecovery} from "../lib/niza-transcript-recovery.ts";

const accepted={turn:7,text:"Sí, guárdala",withdrawals:2};
test("una orden aceptada resiste ruido y conversación ajena, y la retiran un no o una corrección",()=>{
  for(const text of ["","Gracias","Muchas gracias, Niza","Enjuágate la boca","Sí"])
    assert.equal(reviewSaveStands(accepted,{turn:8,text,withdrawals:2}),true,text);
  for(const text of ["No","No, espera","No la guardes","Detente","Corrige la pieza","Falta la anestesia","Era otro paciente","Pero cambia la fecha","Cancela"])
    assert.equal(reviewSaveStands(accepted,{turn:8,text,withdrawals:2}),false,text);
  assert.equal(reviewSaveStands(accepted,{turn:7,text:"Sí, guárdala, pero agrega sutura",withdrawals:2}),false);
  // «No la guardes» y después «Gracias»: la negativa sigue valiendo.
  assert.equal(reviewSaveStands(accepted,{turn:9,text:"Gracias",withdrawals:3}),false);
});
test("tras la pregunta basta una respuesta que no niegue, corrija ni pregunte",()=>{
  const ask="¿Guardo la evolución de Ficha Ficticia?";
  const reply=(...said)=>{const r=new ReviewReply();r.offered("q",3,ask);said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
  for(const text of ["Sí","Guárdala","Está perfecto así, déjala guardada","¿Puedes guardarla?"])assert.equal(reply(text),undefined,text);
  for(const text of ["No la guardes","Sí, pero cambia la pieza","Falta la anestesia"])assert.equal(reply(text),"review_declined",text);
  assert.equal(reply("¿Qué pieza anotaste?"),"review_reply_question");
  // El silencio, el eco de la pregunta y lo dicho antes de preguntar no son respuestas.
  for(const text of ["","¿Guardo","¿Guardo la evolución de Ficha Ficticia?"])assert.equal(reply(text),"review_turn_same",text);
  const early=new ReviewReply();early.offered("q",3,ask);early.hear(3,"Sí, guárdala");
  assert.equal(early.problem("q"),"review_turn_same");
  // Un «gracias» no levanta la negativa; un «sí» nuevo, sí. Otra propuesta empieza de cero.
  assert.equal(reply("No la guardes","Gracias"),"review_declined");
  assert.equal(reply("Espera","Ya, guárdala"),undefined);
  const next=new ReviewReply();next.offered("q",3,ask);next.hear(4,"Sí");next.offered("q2",5,ask);
  assert.equal(next.problem("q2"),"review_turn_same");assert.equal(next.problem("q"),"review_order_binding");
});
test("una voz sin palabras espera al respaldo y solo vale con un sí claro",()=>{
  const make=()=>{const r=new ReviewReply();r.offered("q",3,"¿La guardo?");r.voice();return r;};
  const yes=make();assert.ok(yes.wordless);yes.recovered("Sí, guárdala");assert.equal(yes.problem("q"),undefined);
  const no=make();no.recovered("No la guardes");assert.equal(no.problem("q"),"review_declined");
  const other=make();other.recovered("Enjuágate la boca");assert.equal(other.problem("q"),"review_turn_same");
});
test("el respaldo acepta la misma respuesta cortada, nunca una contradicción",()=>{
  for(const [partial,full] of [["Guárd","Guárdala."],["Guárdalo","Sí, guárdala"],["Sí","Sí, guarda la evolución"]])
    assert.equal(sameReviewAnswer(partial,full),true,partial+full);
  for(const [partial,full] of [["Guárdala","No la guardes"],["No","Sí"],["Sí","Sí, pero cambia la pieza"],["Corrige","Sí"],["Ana","Sí"]])
    assert.equal(sameReviewAnswer(partial,full),false,partial+full);
  assert.equal(withdrawsReviewSave("Sí, guárdala"),false);
});
async function recover(partial,full,overlap=false){
  let now=100,stamp=null,accepts=0,release;
  const events=[],heard=new Promise(done=>{release=done;});
  const r=new TranscriptRecovery({scope:()=>"A",question:()=>"q",now:()=>now,stamp:()=>stamp,valid:()=>true,
    newVoice(){},suspendAuthority(){},observe(state){events.push(state);},transcribe:async()=>{await heard;return full;},
    sameAnswer:sameReviewAnswer,accept(){accepts++;return true;}});
  const run=(ms,voice=false,isolated=true)=>{for(let i=0;i<ms;i+=20){now+=20;r.frame(new Int16Array(320),voice,isolated);}};
  run(600);run(400,true);stamp={turn:2,partial,scope:"A",question:"q"};r.partial(stamp,true);run(1600);
  // Niza empieza a hablar y su eco entra por el micrófono cuando la respuesta ya está completa.
  if(overlap)run(200,true,false);
  release();
  await new Promise(done=>setImmediate(done));
  return {accepts,last:events.at(-1)};
}
test("audio recuperado: cortado se acepta y contradictorio se descarta",async()=>{
  assert.deepEqual(await recover("Guárd","Guárdala."),{accepts:1,last:"recovered"});
  assert.deepEqual(await recover("Guárdala","No la guardes"),{accepts:0,last:"discarded"});
});
test("la voz o el eco de Niza no cancela una respuesta que ya se grabó completa",async()=>{
  assert.deepEqual(await recover("Sí","Sí, guárdala",true),{accepts:1,last:"recovered"});
});
test("odontograma y periodontograma aceptan la respuesta como la evolución",()=>{
  for(const name of ["mark_teeth","set_tooth_status","set_tooth_surface","save_periodontal_exam","revise_existing_evolution"]){
    const reply=(...said)=>{const r=new ReviewReply();r.offered("q",3,"¿Marco la 1.4 ausente?",name);said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
    for(const text of ["Sí","Márcala","Está bien así"])assert.equal(reply(text),undefined,name+text);
    for(const text of ["No la marques","Sí, pero es la 15","Cambia la pieza"])assert.equal(reply(text),"review_declined",name+text);
    assert.equal(reply("No la marques","Gracias"),"review_declined");
    assert.equal(reply(""),"review_turn_same");
  }
});
test("anular, eliminar, cobrar y enviar exigen oír un sí claro, sin esperar el cierre",()=>{
  const cases=[["remove_existing_evolution","¿Confirmas anular la evolución?"],["delete_reminder","¿Elimino ese recordatorio?"],
    ["register_budget_payment","¿Registro el pago?"],["send_appointment_email","¿Envío la cita?"],["press_button","Voy a pulsar «Firmar». ¿Lo hago?"]];
  for(const [name,question] of cases){
    const reply=(...said)=>{const r=new ReviewReply();r.offered("q",3,question,name);said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
    for(const text of ["Sí","Sí, hazlo","Dale","Confirmo"])assert.equal(reply(text),undefined,name+text);
    for(const text of ["No","Sí, pero espera","Mejor no","No, déjalo"])assert.equal(reply(text),"review_declined",name+text);
    for(const text of ["Enjuágate la boca","Gracias","Mira esto"])assert.equal(reply(text),"review_reply_not_affirmative",name+text);
    // Un «sí» que corrige los datos no confirma los de la pregunta, tampoco si el «sí» llegó primero.
    for(const text of ["Sí, cambia el importe a 20000","Sí, cambia el correo","Sí, a otro correo","Sí, veinte mil"]){
      assert.ok(reply(text),name+text);assert.ok(reply("Sí",text),name+text);
      const r=new ReviewReply();r.offered("q",3,question,name);r.hear(4,"Sí");r.recovered(text);assert.ok(r.problem("q"),name+text);
    }
    assert.equal(reply("Sí","Gracias"),undefined);
    assert.equal(reply("Gracias","Sí"),undefined);
    assert.equal(reply("Sí","No, espera"),"review_declined");
    const mute=new ReviewReply();mute.offered("q",3,question,name);mute.voice();
    assert.equal(mute.problem("q"),"review_reply_not_affirmative","una voz sin palabras no basta");
  }
  for(const [name,question,text] of [["remove_existing_evolution","¿Confirmas anular la evolución?","Anúlala"],
    ["delete_reminder","¿Elimino ese recordatorio?","Sí, elimínalo"],["send_appointment_email","¿Envío la cita?","Sí, envía la cita"],
    ["send_appointment_email","¿Envío la cita?","Envíala por favor"]]){
    const r=new ReviewReply();r.offered("q",3,question,name);r.hear(4,text);
    assert.equal(r.problem("q"),undefined,text);
  }
});
test("enviar un correo acepta un sí natural y frena si cambia el envío",()=>{
  const ask="¿Envío el presupuesto número 57 al correo ficha punto prueba arroba ejemplo punto com?";
  for(const name of ["send_budget_email","send_appointment_email","document_email","digest_send"]){
    const reply=(...said)=>{const r=new ReviewReply();r.offered("q",3,ask,name);said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
    for(const text of ["Sí, mándalo","Mándaselo","Claro que sí","Perfecto, envíalo","Ya, mándalo","Ya","Sí, ese es el correo","Sí, está bien","Sí, mándaselo a su correo","Sí, envíaselo al paciente","Sí, por correo, por favor","Sí, al correo que tiene registrado"])
      assert.equal(reply(text),undefined,name+text);
    // Otra frase después del «sí» no lo borra; un cambio, sí.
    assert.equal(reply("Sí, mándalo","Abra la boca"),undefined);
    for(const text of ["No lo mandes","Sí, pero a otro correo","Todavía no"])assert.equal(reply(text),"review_declined",name+text);
    for(const text of ["Sí, a mi correo","Sí, envíalo al correo de Juan","Sí, envíalo al correo personal","Sí, al de la clínica","Sí, a su correo del trabajo","Sí, mi correo","Mándalo a Juan","Sí, el 58","Sí, cincuenta y ocho","Sí, mándalo mañana","Sí, con copia a la clínica","Sí, cambia el importe","Si mañana viene","Gracias","Abra la boca","Sí, mándalo a juan arroba ejemplo"])
      assert.equal(reply(text),"review_reply_not_affirmative",name+text);
    for(const text of ["A mi correo","Mándalo a Juan","Cambia el importe","Mejor mañana"])assert.ok(reply("Sí",text),name+"sí… "+text);
  }
  // Lo que no es un envío sigue exigiendo un «sí» sin agregados.
  const pay=new ReviewReply();pay.offered("q",3,"¿Registro el pago?","register_budget_payment");pay.hear(4,"Sí, abra la boca");
  assert.equal(pay.problem("q"),"review_reply_not_affirmative");
});
test("registrar una prestación con complete_task se contesta como un guardado en la ficha",()=>{
  const save="Para Resina compuesta: Pieza 2.5. Caras mesial y oclusal. ¿La guardo?";
  const reply=(question,...said)=>{const r=new ReviewReply();r.offered("q",3,question,"complete_task");said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
  for(const text of ["Sí","Guárdala","Sí, guárdala","Sí, guarda la prestación","Perfecto, guárdala","Está bien","Correcto"])
    assert.equal(reply(save,text),undefined,text);
  for(const text of ["No","No la guardes","Sí, pero es la 26","Espera","Cambia la cara"])assert.equal(reply(save,text),"review_declined",text);
  assert.equal(reply(save,"Guárdala","No, espera"),"review_declined");
  // Una secuencia de pantalla puede eliminar, enviar o cobrar: exige un «sí» o repetir la orden del botón nombrado.
  const press="Falta «Guardar» en «Nueva nota». ¿Lo hago?",remove="Falta «Eliminar». ¿Lo hago?";
  for(const text of ["Sí","Guárdala","Sí, guárdalo","Perfecto, guárdala"])assert.equal(reply(press,text),undefined,text);
  assert.equal(reply(remove,"Elimínalo"),undefined);
  for(const text of ["Abra la boca","Guárdalo","Está bien"])assert.equal(reply(remove,text),"review_reply_not_affirmative",text);
  assert.equal(reply(remove,"No lo elimines"),"review_declined");
});
test("reclamar que no se guardó no es negarse a guardar",()=>{
  const reply=(...said)=>{const r=new ReviewReply();r.offered("q",3,"¿La guardo?");said.forEach((text,i)=>r.hear(4+i,text));return r.problem("q");};
  for(const text of ["No la guardaste, guárdala","No se guardó, guárdala","¿Por qué no la guardaste? Guárdala","Todavía no la has guardado, guárdala","¿Por qué no guardas? Guárdala"]){
    assert.equal(reply(text),undefined,text);assert.equal(withdrawsReviewSave(text),false,text);
  }
  // Sin una orden después, no autoriza; la propuesta sigue y un «guárdala» posterior la guarda.
  assert.equal(reply("No la guardaste"),"review_declined");
  assert.equal(reply("No la guardaste","Guárdala"),undefined);
  // Un «no» aparte es una respuesta, no parte del reclamo.
  for(const text of ["No, la guardaste antes","No, está guardada en la ficha","No. Ya quedó guardada","No, la guardaste antes, guarda silencio"]){
    assert.equal(reply(text),"review_declined",text);assert.equal(withdrawsReviewSave(text),true,text);
  }
  for(const text of ["No la guardes","No la guardo","No la guardes, guárdala","No se guardó y no la guardes","No la guardaste, espera","No la guardaste, corrige la pieza y guárdala","No la guardaste, no guarda"])
    assert.equal(reply(text),"review_declined",text);
  assert.equal(reply("No, espera","Guárdala"),undefined);
  assert.equal(reply("Guárdala","No, espera"),"review_declined");
});
