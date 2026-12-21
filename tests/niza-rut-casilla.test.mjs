import test from "node:test";
import assert from "node:assert/strict";
import { patientRutLabel, intakeRutProblem, sameRut } from "../lib/live-rut-field.ts";
import { LiveRutGuard } from "../lib/live-rut-guard.ts";
import { prepareLivePatientIntake } from "../lib/live-patient-intake.ts";
import { pickBox } from "../lib/live-form.ts";

const rut = "12.345.678-5";
const box = { label: "RUN / RUT", kind: "texto", value: "" };
for (const label of ["RUT","RUN","root","rol RUT","R.U.T.","rol único tributario","Rol Unico Nacional","RUN / RUT"]) {
  test("Ingreso de identificación por " + label, () => {
    assert.ok(patientRutLabel(label));
    assert.equal(pickBox(label,[{...box,label:"RUT del tutor"},box]).match,box);
    const text = label + " 12345678-5";
    const result = new LiveRutGuard().check("fill_field",{label,text},1,text,true,42,true);
    assert.equal(result.question,undefined);
    assert.equal(result.args.text,rut);
    assert.equal(prepareLivePatientIntake({rut:text},"2026-12-21").fields.rut,rut);
  });
}
test("solo se continúa en la ficha activa del ingreso", () => {
  const patient = {id:42,rut:null};
  assert.equal(intakeRutProblem(42,42,patient,rut),undefined);
  assert.ok(intakeRutProblem(42,43,patient,rut));
  assert.ok(intakeRutProblem(42,42,undefined,rut));
  assert.ok(intakeRutProblem(43,43,patient,rut));
  assert.ok(intakeRutProblem(42,42,{id:42,rut:"AB123456"},rut));
  assert.ok(intakeRutProblem(42,42,patient,"12.345.678-6"));
  assert.ok(sameRut(rut,"123456785"));
  assert.ok(!sameRut(rut,"123456786"));
});
test("no confunde el documento del tutor ni dos pacientes", () => {
  assert.ok(!patientRutLabel("RUT del tutor"));
  assert.ok(!pickBox("RUT",[{...box,label:"RUT del tutor"}]).match);
  assert.ok(pickBox("root",[box,box]).ambiguous);
});

test("fill_field identifica el control marcado y comprueba que conserve el RUT", async () => {
  const { runLiveUi, CONTROL } = await import("../lib/live-ui.ts");
  class Input {
    isConnected = true;
    type = "text";
    get value() { return this.current; }
    set value(v) { this.current = v; }
    getAttribute(key) { return ({"aria-label":"Identificación", "data-patient-rut":"true"})[key] ?? null; }
    closest() { return null; }
    matches() { return false; }
    getClientRects() { return [1]; }
    scrollIntoView() {}
    dispatchEvent(event) { if (event.type==="input") this.received = this.value; }
  }
  const input = new Input();
  const mocks = {
    document: { querySelectorAll: selector => selector === CONTROL ? [input] : [] },
    HTMLInputElement: Input, HTMLSelectElement: class {}, HTMLTextAreaElement: class {},
    getComputedStyle: () => ({visibility:"visible"})
  };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.assign(globalThis,mocks);
    const args = {label:"rol único nacional",text:"12345678-5"};
    assert.equal((await runLiveUi("fill_field",args)).done,true);
    assert.equal(input.received,rut);
    input.dispatchEvent = () => { input.value = ""; };
    assert.equal((await runLiveUi("fill_field",args)).done,false);
  } finally {
    for (const key of Object.keys(mocks)) {
      if (previous[key]) Object.defineProperty(globalThis,key,previous[key]);
      else delete globalThis[key];
    }
  }
});
