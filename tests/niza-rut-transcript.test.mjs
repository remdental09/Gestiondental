import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveRutGuard } from "../lib/live-rut-guard.ts";
import { fieldValue } from "../lib/live-ui.ts";

const a = "12.345.678-5", b = "11.111.111-1";
test("voz/chat: no usa un RUT válido inventado cuando difiere de la transcripción",()=>{
  const guard = new LiveRutGuard();
  let result = guard.check("fill_new_patient_form",{name:"Paciente Prueba",rut:b},1,"Su RUN es doce millones trescientos cuarenta y cinco mil seiscientos setenta y ocho raya cinco",true);
  assert.match(result.question.nextQuestion,/12\.345\.678-5/);
  result = guard.check("fill_new_patient_form",{rut:b},1,"Su RUN es 12.345.678-5",true);
  assert.ok(result.question);
  result = guard.check("fill_new_patient_form",{rut:b},2,"sí",true);
  assert.equal(result.question,undefined);
  assert.equal(result.args.rut,a);
});
test("se conserva el cuerpo exacto y se incorpora solo el verificador dictado",()=>{
  const guard = new LiveRutGuard();
  const result = guard.check("fill_new_patient_form",{rut:b},1,"RUT 12.345.678",true);
  assert.match(result.question.nextQuestion,/12\.345\.678.*después del guion/);
  const corrected = guard.check("fill_new_patient_form",{rut:b},2,"cinco",true);
  assert.equal(corrected.args.rut,a);
  assert.equal(corrected.question,undefined);
});
test("sin transcripción final o con verificador erróneo no se usa la propuesta",()=>{
  const guard = new LiveRutGuard();
  for (const [text,final] of [["RUT 12.345.678-5",false],["RUT 12.345.678 guion seis",true],["No lo sé",true]]) {
    assert.ok(guard.check("find_patient",{query:b},1,text,final).question);
  }
});
test("se aplica también a la búsqueda anticipada y al contacto (sin mezclar fichas)",()=>{
  const guard = new LiveRutGuard();
  assert.ok(guard.check("select_engine",{patient:b},1,"busca por RUT 12.345.678-5",true).question);
  assert.equal(guard.check("find_patient",{query:b},2,"correcto",true).args.query,a);
  assert.equal(guard.check("update_patient_contact",{patientId:1,rut:a},3,"actualiza su RUN 12.345.678-5",true).args.rut,a);
  assert.ok(guard.check("update_patient_contact",{patientId:2,rut:a},4,"sí",true).question);
  assert.ok(guard.check("update_patient_contact",{patientId:1,rut:a},4,"sí",true).question, "cambiar de ficha invalida la prueba anterior");
});
test("no cambia pasaportes ni permite escribir un RUT inválido directamente en un formulario",()=>{
  const guard = new LiveRutGuard();
  assert.deepEqual(guard.check("fill_new_patient_form",{rut:"AB123456",documentType:"pasaporte"},1,"pasaporte AB123456",true),{args:{rut:"AB123456",documentType:"pasaporte"}});
  assert.equal(fieldValue({type:"text"},"RUN / RUT","12.345.678-6"),null);
  assert.equal(fieldValue({type:"text"},"RUN / RUT","no sé"),null);
  assert.equal(fieldValue({type:"text"},"RUN / RUT",a),a);
});
test("los argumentos cotejados se usan en las rutas reales",()=>{
  const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
  assert.match(panel,/rutGuard\.current\.check\(item\.name, callArgs/);
  assert.match(panel,/callArgs = rutCheck\.args/);
  assert.match(panel,/const patientArgs = callArgs/);
  assert.match(panel,/const parsedArgs = callArgs/);
  assert.match(panel,/!rutCheck\.question \? patientSearchAlongside/);
});

test("el ingreso por voz verifica una vez incluso un RUT válido que pudo oírse mal",()=>{
  const guard = new LiveRutGuard();
  const review = guard.check("fill_new_patient_form",{rut:a},1,"12.345.678-5",true,undefined,true);
  assert.match(review.question.nextQuestion,/12\.345\.678-5/);
  const confirmed = guard.check("fill_new_patient_form",{rut:a},2,"sí, correcto",true,undefined,true);
  assert.equal(confirmed.args.rut,a);
  assert.equal(confirmed.question,undefined);
  const chat = new LiveRutGuard().check("fill_new_patient_form",{rut:a},1,a,true,undefined,false);
  assert.equal(chat.question,undefined);
});
