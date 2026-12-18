import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {engineHomes} from "../lib/niza-engines.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "../lib/live-voice-confirm.ts";
test("anulación exige confirmación de la evolución y la versión exactas",()=>{
 const args={patientId:7,evolutionId:11,mode:"annul",reason:"error de registro",expectedBody:"Texto anterior",expectedTitle:"Evolución"};
 const offer=askVoiceConfirmation("remove_existing_evolution",args,"¿Confirmas?");
 assert.equal(takeVoiceConfirmation("remove_existing_evolution",{...args,evolutionId:12,confirmationId:offer.confirmationId}),false);
 const second=askVoiceConfirmation("remove_existing_evolution",args,"¿Confirmas?");
 assert.equal(takeVoiceConfirmation("remove_existing_evolution",{...args,confirmationId:second.confirmationId}),true);
 assert.equal(takeVoiceConfirmation("remove_existing_evolution",{...args,confirmationId:second.confirmationId}),false);
 assert.ok(engineHomes("remove_existing_evolution").includes("clinico"));
});
test("la ruta clínica comprueba la versión y conserva los controles de autoría",()=>{
 const source=readFileSync(new URL("../app/api/clinical/route.ts",import.meta.url),"utf8");
 for(const action of ["annulEvolution","deleteEvolution"]){
  const block=source.split('if (action === "'+action+'")')[1].split('    if (action === "')[0];
  assert.match(block,/expectedBody/);
  assert.match(block,/expectedTitle/);
  assert.match(block,/mayChangeEvolution/);
 }
});
