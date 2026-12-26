import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {executionPolicy} from "../lib/niza-execution.ts";
import {withdrawsDictation} from "../lib/live-voice-confirm.ts";
import {LiveRutGuard} from "../lib/live-rut-guard.ts";

const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
test("ingresar, agendar y recordar son órdenes directas: ningún control exige su confirmationId",()=>{
  for(const name of ["fill_new_patient_form","create_appointment","create_reminder","update_patient_contact"])
    assert.equal(executionPolicy(name,{}).kind,"effect",name);
  assert.match(panel,/const directOrder=policy\.kind==="effect"&&typeof callArgs\.confirmationId!=="string"/);
  // Los dos controles de #1221 que las bloqueaban (26-dic-2026, PC).
  assert.doesNotMatch(panel,/declinesClinicalWrite\(utteranceRef\.current\)\|\|typeof callArgs\.confirmationId!=="string"/);
  assert.doesNotMatch(panel,/recoveryRevoked&&policy\.kind==="effect"\)\)/);
});
test("en un ingreso, una negativa lo detiene y un dato negativo no",()=>{
  for(const text of ["No, no registres al paciente","No lo ingreses","No quiero ingresarlo","No quiero que lo registres","Cancela el ingreso","Detente","Espera","No la crees","Mejor no"])
    assert.equal(withdrawsDictation(text),true,text);
  for(const text of ["No","No tiene teléfono","No registra correo","No, no tiene","Ingresa a Ana Prueba, no registra alergias","No sabe su RUT","Siguiente"])
    assert.equal(withdrawsDictation(text),false,text);
});
test("sin el cierre de la frase, el RUT del ingreso igual se valida",()=>{
  const guard=new LiveRutGuard();
  const good=guard.check("fill_new_patient_form",{name:"Ficha Ficticia",rut:"12.345.678-5"},1,"Ficha Ficticia, rut 12.345.678-5",false);
  assert.equal(good.question,undefined);
  const bad=new LiveRutGuard().check("fill_new_patient_form",{name:"Ficha Ficticia",rut:"12.345.678-9"},1,"Ficha Ficticia, rut 12.345.678-9",false);
  assert.ok(bad.question,"un RUT que no valida nunca se escribe");
});
