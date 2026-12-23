import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prepareLivePatientIntake } from "../lib/live-patient-intake.ts";
import { fieldValue, findWantedButton } from "../lib/live-ui.ts";
import { outputAwaitsAnswer, silenceVerdict } from "../lib/live-idle.ts";
import { liveTaskUpdate } from "../lib/live-task.ts";
import { liveFailureMessage } from "../lib/live-failures.ts";
import { settledDraftView, onDelta, onSpeechStarted } from "../lib/live-transcript-turn.ts";
import { isBudgetDisplayRequest } from "../lib/niza-budget-presentation.ts";
import { toothFromLabel } from "../lib/live-tooth-target.ts";
import { runLiveComputer, toothDetailMatches } from "../lib/live-computer.ts";

const intake = (education, skip) => prepareLivePatientIntake({ education, skip }, "2026-12-22");
const buttons = (...names) => names.map((label, index) => ({ label, index }));

test("Documentación acepta nombres sin debilitar la validación de fecha o de RUT", () => {
  assert.equal(fieldValue({type:"search"}, "Buscar paciente por nombre o RUT", "Ana Prueba"), "Ana Prueba");
  assert.equal(fieldValue({type:"date"}, "Fecha de nacimiento", "Ana Prueba"), null);
  assert.equal(fieldValue({type:"text"}, "RUN / RUT", "Ana Prueba"), null);
});
test("escolaridad omitida no bloquea el resto del ingreso ni inventa un valor", () => {
  for (const r of [intake("siguiente"), intake("no sé", ["education"])]) {
    assert.deepEqual(r.skip, ["education"]);
    assert.equal(r.fields.education, undefined);
    assert.deepEqual(r.problems, []);
  }
  assert.equal(intake("sin educación formal").fields.education, "Sin estudios");
  assert.equal(intake("no sé si tiene básica o media").problems.length, 1);
});
test("el aviso por homónimo espera respuesta y conserva la comprobación de identidad", () => {
  const same = JSON.stringify({alreadyRegistered:true, created:false});
  assert.equal(outputAwaitsAnswer(same), true);
  assert.equal(liveFailureMessage(same), null);
  assert.equal(intake("media").differentPerson, undefined);
});
test("documento pendiente sigue activo a los 15 segundos y la emisión lo cierra", () => {
  for (const status of [{filled:true},{inProgress:true},{pendingFields:["campo"]}]) {
    const update = liveTaskUpdate("fill_clinical_document", JSON.stringify(status));
    assert.deepEqual(update,{action:"start",kind:"documento"});
    assert.equal(silenceVerdict({now:30000,startedAt:0,lastActivityAt:15000,lastWorkAt:6000,working:false,taskOpen:update.action==="start"}).close,false);
  }
  assert.equal(liveTaskUpdate("fill_clinical_document",'{"filled":true,"emitted":true}').action,"clear");
});
test("la detención voluntaria no oculta los fallos de acciones ejecutadas", () => {
  const event = {stopped:true,blocked:true,executed:false,message:"Detenido"};
  assert.equal(liveFailureMessage(JSON.stringify(event)),null);
  assert.equal(liveFailureMessage(JSON.stringify({...event,executed:true,ok:false,message:"Falló"})),"Falló");
});
test("vista explícita sin evento final, solo tras silencio y sin validar el turno para escritura", () => {
  let s = onSpeechStarted({turn:1,text:"guarda",final:true,fresh:false});
  for (const delta of ["Muéstrame ", "el borrador"]) s = onDelta(s,delta);
  assert.equal(s.final,false);
  assert.ok(settledDraftView(s.text,2000,1900,3300) && isBudgetDisplayRequest(s.text,true));
  for (const t of ["no me muestres el borrador","muéstrame","muéstrame el presupuesto y guárdalo","envíalo","descarta","guarda","sí"]) assert.equal(settledDraftView(t,2000,1900,3300),false);
  for (const args of [[0,1900,3300],[2000,3000,3300],[2000,1900,14000]]) assert.equal(settledDraftView(s.text,...args),false);
  assert.equal(outputAwaitsAnswer('{"reason":"transcript_pending"}'),true);
});
test("edición y PFU requieren destino inequívoco", () => {
  assert.equal(findWantedButton("Editar datos",buttons("Editar paciente","Editar presupuesto")).match.index,0);
  assert.equal(findWantedButton("Editar datos",buttons("Editar datos del tutor")).match,undefined);
  const b = buttons("Corona unitaria (PFU)Prótesis fija","Corona provisoriaPrótesis fija","Puente fijo");
  assert.equal(findWantedButton("Corona PFU",b).match.index,0);
  assert.ok(findWantedButton("Corona",b).ambiguous);
  assert.ok(findWantedButton("Corona PFU",buttons("Corona unitaria","Corona unitaria")).ambiguous);
});
test("odontograma reconoce FDI y deja la referencia de la vista actual ante un desacuerdo", () => {
  assert.equal(toothFromLabel("pieza FDI 25"),25);
  assert.equal(typeof runLiveComputer,"function");
  assert.equal(toothDetailMatches("25","25"),true);
  assert.equal(toothDetailMatches("25","26"),false);
  assert.equal(toothDetailMatches("25",null),false);
  assert.ok(readFileSync(new URL("../components/tooth-3d-modal.tsx",import.meta.url),"utf8").includes("data-live-tooth-detail={tooth}"));
  assert.ok(readFileSync(new URL("../components/tooth-evolve.tsx",import.meta.url),"utf8").includes("aria-label={preset.label}"));
  const src=readFileSync(new URL("../lib/live-computer.ts",import.meta.url),"utf8");
  assert.match(src,/chartScope \? toothFromLabel/);
  assert.match(src,/view: \[\.\.\.viewHead\(\), \.\.\.choices\]/);
  assert.match(src,/!check.verified && args.double === true/);
});
