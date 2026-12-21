import test from "node:test";
import assert from "node:assert/strict";
import { spokenRut, prepareLivePatientIntake, livePatientFunctions, newPatientGuide } from "../lib/live-patient-intake.ts";
import { inEngine, NIZA_ENGINE_INSTRUCTION } from "../lib/niza-engines.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
const ok={status:"ok",rut:"12.345.678-5"};
for (const text of ["12 345 678 guion cinco","12, 345, 678 raya cinco","12 millones 345 mil 678 guion cinco","doce millones trescientos cuarenta y cinco mil seiscientos setenta y ocho guion cinco","uno dos tres cuatro cinco seis siete ocho guion cinco","12.345.678 dígito verificador es cinco","12.345.678 cinco","root 12.345.678 guion cinco","12.345.678-5"]) {
  test("RUT mixto: "+text,()=>assert.deepEqual(spokenRut(text),ok));
}
test("no deduce el verificador de un cuerpo con grupos",()=>{
  for(const input of ["12.345.678","12 345 678","12, 345, 678"]) assert.deepEqual(spokenRut(input),{status:"missing_dv",heard:"12.345.678"});
});
test("verificador incorrecto no se corrige y no se escribe",()=>{
  assert.deepEqual(spokenRut("12 345 678 guion seis"),{status:"invalid",heard:"12.345.678-6"});
  const result=prepareLivePatientIntake({rut:"12.345.678 guion seis"},"2026-12-16");
  assert.equal(result.fields.rut,undefined);assert.equal(result.problems.length,1);
});
test("solo pide el verificador faltante y luego acepta el RUT completo",()=>{
  const partial=prepareLivePatientIntake({rut:"12 345 678"},"2026-12-16");
  assert.match(partial.problems[0].message,/mismo cuerpo/);assert.equal(partial.fields.rut,undefined);
  assert.equal(prepareLivePatientIntake({rut:"12 345 678 guion cinco"},"2026-12-16").fields.rut,"12.345.678-5");
});
test("ingreso directo sin cambio de motor y pregunta breve",()=>{
  for(const engine of ["directo","clinico","gestion"]) assert.ok(inEngine("fill_new_patient_form",engine));
  assert.match(NIZA_ENGINE_INSTRUCTION,/Para nuevo ingreso usa directamente fill_new_patient_form/);
  assert.match(nizaInstructions("directo",{engines:true},""),/Ingreso de paciente nuevo: usa directamente fill_new_patient_form/);
  assert.match(livePatientFunctions[0].description,/Con RUT válido, pasa a nextQuestion/);
  assert.equal(newPatientGuide({name:"Ana Prueba"}).nextQuestion,"¿Cuál es su RUT, con el dígito verificador?");
});

test("RUN no completado por inferencia: no rellena ceros ni acepta cuerpos ambiguos",()=>{
  assert.equal(spokenRut("ocho, once, cuatrocientos sesenta y seis guion ocho").status,"unclear");
  assert.equal(spokenRut("81114668").status,"ambiguous"); // también puede ser el cuerpo de 8 cifras
  assert.equal(spokenRut("8111466").status,"missing_dv");
  assert.equal(spokenRut("12.345.678 guion cinco o seis").status,"unclear");
  assert.deepEqual(spokenRut("1 2 3 4 5 6 7 0 raya letra ka"),{status:"ok",rut:"12.345.670-K"});
});

test("si el dictado termina en guion solo pide el verificador; ca se entiende como K",()=>{
  assert.deepEqual(spokenRut("12.345.678 guion"),{status:"missing_dv",heard:"12.345.678"});
  assert.deepEqual(spokenRut("12.345.670 raya ca"),{status:"ok",rut:"12.345.670-K"});
});
