import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { icd10For } from "../lib/icd10.ts";
import { LiveDictationBridge, validClinicalDictationDate } from "../lib/live-dictation-bridge.ts";

test("CIE-10 equivalente de diagnósticos dentales comunes", () => {
  assert.equal(icd10For("DA09.0"), "K04.0");
  assert.equal(icd10For("DA08.0&XA6FX3"), "K02.1");
  assert.equal(icd10For("DA08.0"), "K02.9");
  assert.equal(icd10For("DA00.0"), "");
});

test("Niza usa el motor de dictado y guarda los diagnósticos con la evolución", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(panel, /routeEvolutionCall\(incomingItem\)/);
  assert.doesNotMatch(panel, /motorTriedRef/);
  assert.match(panel, /liveDictationBridge\.prepare\(/);
  assert.match(panel, /action: "setEvolutionDiagnoses"/);
  assert.match(dictation, /cie10:item.code \? icd10For\(item.code\)/);
  assert.match(dictation, /action: "setEvolutionDiagnoses"/);
  assert.match(dictation, /sameDiagnosisTags\(dxTags, rereadNote.diagnoses/);
  assert.match((readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/niza-instructions.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/live-evolution-guide.ts", import.meta.url), "utf8")), /SIEMPRE usa primero structure_clinical_evolution/);
});

test("Niza pasa los cambios estructurados al revisor de la ficha", async () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(panel, /await liveDictationBridge.prepare/);
  assert.match(dictation, /liveDictationBridge.register/);
  assert.doesNotMatch(panel, /gd-dictation-load|fetch\("\/api\/dictation\/structure"/);
  assert.match(dictation, /await structure\(request.transcript, true, current, request.onAccepted, sessionNote\?\.body\)/);
  const bridge = new LiveDictationBridge();
  const proposal = {prepared:true,shown:true,saved:false,pendingStructuredChanges:{odontogram:2,perio:1,diagnoses:1},message:"Simulado"};
  let count = 0;
  bridge.register({patientId:7,isOpen:()=>false,prepare:async()=>{count++;return proposal}});
  assert.deepEqual(await bridge.prepare({patientId:7,transcript:"Dictado ficticio",isCurrent:()=>true}),proposal);
  assert.equal(count,1);
});

test("La fecha clínica dictada viaja con el relato a la ficha y se limpia si no hay fecha", async () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const dictation = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  assert.match(panel, /validClinicalDictationDate\(args.clinicalDate, santiagoToday\(\)\)/);
  assert.match(panel, /liveDictationBridge.prepare\(\{patientId,transcript,clinicalDate:date/);
  assert.match(dictation, /setAttentionDate\(\(sessionNote \? sessionNote.clinicalDate \?\? sessionNote.date : request.clinicalDate\) \?\? ""\)/);
  assert.match(dictation, /attentionDate \? \{ clinicalDate:/);
  const today="2026-12-12";
  for (const date of ["2026-12-12","2024-02-29","2026-01-01"]) assert.equal(validClinicalDictationDate(date,today),true);
  for (const date of ["2026-12-13","2026-02-29","2026-04-31","12-12-2026",null,undefined]) assert.equal(validClinicalDictationDate(date,today),false);
  const bridge=new LiveDictationBridge();const dates=[];
  bridge.register({patientId:7,isOpen:()=>false,prepare:async request=>{dates.push(request.clinicalDate);return {prepared:true,shown:true,saved:false,message:"Simulado"}}});
  await bridge.prepare({patientId:7,transcript:"Relato ficticio",clinicalDate:"2026-12-01",isCurrent:()=>true});
  await bridge.prepare({patientId:7,transcript:"Otro relato ficticio",isCurrent:()=>true});
  assert.deepEqual(dates,["2026-12-01",undefined]);
});
