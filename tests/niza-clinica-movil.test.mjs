import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { isMobilePhoneBrowser } from "../lib/live-call-interruption.ts";
import { createMobileClinicalScope, MobileClinicalScope } from "../lib/mobile-clinical.ts";
import { androidHandsFree } from "../lib/android-audio-guard.ts";
import { mobileClinicalSearch } from "../lib/niza-order-guide.ts";
import { setNizaNumbering, getNizaNumbering } from "../lib/dental-numbering-preference.ts";
import { mobileMarks, mobileMarkConfirmation } from "../lib/mobile-chart.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { evolutionSaveQuestion } from "../lib/live-evolution-guide.ts";

const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
const init = panel.match(/const clinicalVoice = [^;]+;/)[0];
const start = (ua, chat = false, floating = true) => runInNewContext(init + " clinicalVoice", {
  mobileSession: isMobilePhoneBrowser(ua), floating, startsInChat: chat, createMobileClinicalScope,
});
const devices = [
  ["Android", "Mozilla/5.0 (Linux; Android 14) Chrome/135 Mobile Safari/537.36", true],
  ["WebView", "Mozilla/5.0 (Linux; Android 14; wv) SpeakDentApp/1", true],
  ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile Safari/604.1", false],
];
const patient = {id:42, name:"Alba Ejemplo"};
const found = {mobileIdentified:"name", matchCount:1, matches:[patient]};
for (const [device, ua, androidAudio] of devices) {
  test(device + " usa la misma sesión clínica y conserva su ruta de audio", () => {
    const session = start(ua);
    assert.ok(session instanceof MobileClinicalScope);
    assert.equal(androidHandsFree(ua,true,false),androidAudio);
    assert.equal(start(ua,true),undefined);
    assert.equal(start(ua,false,false),undefined);
    assert.equal(session.found(found,1),42);
    assert.equal(session.resolve("open_patient_record",{},1,99).directId,42);
    session.arrived(42,2,patient.name);
    assert.equal(session.resolve("list_patient_evolutions",{lastVisit:true},2).args.patientId,42);
    const dictation = session.resolve("structure_clinical_evolution",{patientId:42},2);
    assert.equal(dictation.args.fullName,patient.name);
    const marks = session.resolve("mark_teeth",{changes:[{tooth:"Chile 30",status:"Ausente"}]},2,42);
    const plan = mobileMarks(marks.args);
    assert.equal(plan.actions[0].args.patientId,42);
    assert.equal(plan.actions[0].args.toothFDI,36);
    const question = evolutionSaveQuestion({patientName:patient.name,chartNext:plan.actions.length>0});
    assert.match(question,/después te pregunto por el odontograma\. ¿Guardo la evolución de Alba Ejemplo\?$/);
    const save = {patientId:42,reviewId:"ejemplo",revision:"r1"};
    const offer = askVoiceConfirmation("save_clinical_review",save,question);
    session.found({...found,matchCount:2,needsClarification:true},2);
    assert.ok(session.resolve("open_patient_record",{patientId:42},2,42).problem);
    session.found(found,2);
    assert.equal(takeVoiceConfirmation("save_clinical_review",{...save,confirmationId:offer.confirmationId}),false);
    for (const tool of ["get_patient_record","get_dental_chart","mark_teeth","save_clinical_review"]) {
      assert.ok(session.resolve(tool,{patientId:99},2,99).problem);
    }
    assert.equal(session.resolve("save_clinical_review",save,3,42).recordSignal,"record_changed");
  });
}

test("la voz clínica móvil no cambia el escritorio ni depende del supervisor de audio", () => {
  assert.equal(start("Windows NT 10.0"),undefined);
  const clinical = panel.slice(panel.indexOf("const clinicalVoice ="),panel.indexOf("if(!mobileSession && !startsInChat)"));
  assert.ok(clinical.includes("applyMobileChart(actions"));
  assert.doesNotMatch(clinical,/androidHandsFree\(|navigator\.userAgent|\bAndroid\b|\biPhone\b/);
  assert.match(clinical,/allowText:reviewStands\(\)/);
  assert.match(clinical,/!saveConsent\.matches\(plan\)/);
  assert.match(clinical,/reviewSaveStands\(accepted,\{turn:budgetTurnRef\.current,text:utteranceRef\.current,withdrawals:reviewWithdrawalsRef\.current\}\)/);
});

test("la orden clínica conserva la identificación aunque mencione una segunda tarea", () => {
  for (const engine of [undefined,"clinico"]) {
    for (const order of ["Abre la ficha de Alba Ejemplo para ver su periodontograma",
      "Evoluciona a Alba Ejemplo y revisa su radiografía",
      "Marca el odontograma de Alba Ejemplo y prepara una receta",
      "Consulta la anamnesis antes de preparar su certificado"]) {
      assert.equal(mobileClinicalSearch(order,[],engine),true,order);
    }
  }
  for (const order of ["Agenda una cita para revisar la evolución","Reagenda el periodontograma",
    "Emite una receta","Busca el presupuesto de la ficha","Cancela la cita de control de la evolución"]) {
    assert.equal(mobileClinicalSearch(order,[]),false,order);
  }
});

test("si la misma frase ahora señala otra pieza, hace falta una nueva confirmación", () => {
  const old = getNizaNumbering();
  const args = {patientId:42,fullName:patient.name,changes:[{tooth:"12",status:"Ausente"}]};
  const resolve = () => mobileMarkConfirmation(args, mobileMarks(args).actions);
  try {
    setNizaNumbering("chile");
    const first = resolve();
    assert.equal(first.resolvedMarks[0].args.toothFDI,24);
    const offer = askVoiceConfirmation("mark_teeth", first, "¿Marcar la pieza?");
    setNizaNumbering("fdi");
    const other = resolve();
    assert.equal(other.resolvedMarks[0].args.toothFDI,12);
    assert.equal(takeVoiceConfirmation("mark_teeth",{...other,confirmationId:offer.confirmationId}),false);
    const next = askVoiceConfirmation("mark_teeth", other,"¿Marcar la nueva pieza?");
    assert.equal(takeVoiceConfirmation("mark_teeth",{...resolve(),confirmationId:next.confirmationId}),true);
    assert.equal(takeVoiceConfirmation("mark_teeth",{...resolve(),confirmationId:next.confirmationId}),false);
    assert.match(panel,/const chartArgs = clinicalVoice \? mobileMarkConfirmation\(targetArgs, plan.actions\) : targetArgs/);
  } finally { setNizaNumbering(old); }
});

test("el código de la pregunta no autoriza la misma intervención, el silencio ni una negativa", async () => {
  const { mobileVoiceQuestions, mobileClinicalStop, declinesClinicalWrite } = await import("../lib/live-voice-confirm.ts");
  const ask = mobileVoiceQuestions(() => 7);
  for (const tool of ["save_clinical_review","save_periodontal_exam","mark_teeth","set_tooth_status","set_tooth_surface"]) {
    const args = {patientId:42,revision:"r1"};
    const offer = ask(tool,args,"¿Confirmas?");
    const answer = {...args,confirmationId:offer.confirmationId};
    assert.equal(mobileClinicalStop(tool,answer,7,"Sí",false,true).executed,false);
    assert.equal(mobileClinicalStop(tool,answer,8,"",true,false).executed,false);
    assert.equal(mobileClinicalStop(tool,answer,8,"Sí, pero cambia la pieza",false,true).executed,false);
    assert.equal(mobileClinicalStop(tool,answer,8,"¿Qué día fue?",false,true).executed,false);
    assert.equal(mobileClinicalStop(tool,answer,8,"No, no la guardes",false,true).cancelled,true);
    assert.equal(takeVoiceConfirmation(tool,answer),false);
    const next = {...args,confirmationId:ask(tool,args,"¿Confirmas?").confirmationId};
    assert.equal(mobileClinicalStop(tool,next,8,"Sí, confirma",false,true),undefined);
    assert.equal(takeVoiceConfirmation(tool,next),true);
  }
  for (const words of ["no","no por ahora","no todavía","No, déjalo así","Niza, no lo guardes","no quiero que la marques","todavía no","espera","sí, pero no guardes","guárdala después"])
    assert.equal(declinesClinicalWrite(words),true,words);
  for (const words of ["no hay cambios","no hay dolor","sin molestias","no presenta sangrado","sí, guárdala","dale"])
    assert.equal(declinesClinicalWrite(words),false,words);
  const removal = ask("remove_existing_evolution",{patientId:42},"¿Quitar?");
  assert.equal(mobileClinicalStop("remove_existing_evolution",removal,8,"Sí, guárdala",false,true).executed,false);
  assert.equal(mobileClinicalStop("structure_clinical_evolution",{},8,"No",false,true),undefined);
  assert.equal(mobileClinicalStop("find_patient",{},8,"Espera",false,true),undefined);
});

test("el sí que especifica otra tarea no autoriza una escritura clínica diferente", async () => {
  const { mobileVoiceQuestions, mobileClinicalStop } = await import("../lib/live-voice-confirm.ts");
  const ask = mobileVoiceQuestions(() => 1);
  for (const [tool,yes,other] of [
    ["save_clinical_review","Sí, guarda la evolución","Sí, guarda el examen"],
    ["save_periodontal_exam","Sí, guarda el examen periodontal","Sí, guarda la evolución"],
    ["mark_teeth","Sí, aplica los cambios","Sí, guarda la evolución"],
    ["remove_existing_evolution","Sí, elimínala","Sí, guarda la evolución"],
  ]) {
    const args = {patientId:42};
    const answer = {...args,confirmationId:ask(tool,args,"¿Confirmas?").confirmationId};
    assert.equal(mobileClinicalStop(tool,answer,2,other,false,true)?.executed,false,tool);
    assert.equal(mobileClinicalStop(tool,answer,3,yes,false,true),undefined,tool);
    assert.equal(takeVoiceConfirmation(tool,answer),true);
  }
});
