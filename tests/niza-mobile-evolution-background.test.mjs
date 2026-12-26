import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {showCurrentClinicalReview} from "../lib/live-show-phrase.ts";
import {LiveDictationBridge} from "../lib/live-dictation-bridge.ts";

test("la revisión interna conserva el relato y recibe la indicación de no mostrar", async () => {
  const bridge = new LiveDictationBridge();
  let received;
  bridge.register({patientId: 7, isOpen: () => false, prepare: async request => {
    received = request;
    return {prepared:true, shown:false, saved:false, message:"Preparada"};
  }});
  const result = await bridge.prepare({patientId:7, transcript:"Control ficticio", mobileBackground:true, isCurrent:()=>true});
  assert.equal(received.mobileBackground, true);
  assert.equal(received.transcript, "Control ficticio");
  assert.equal(result.shown, false);
  assert.equal(result.saved, false);
});

test("el diálogo visual se separa de la revisión y solo se revela por orden", () => {
  const review = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url),"utf8");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url),"utf8");
  assert.match(review, /<Dialog open=\{open && !voiceBackground\}/);
  assert.match(review, /setVoiceBackground\(request\.mobileBackground === true\)/);
  assert.match(panel, /mobileSession&&!mobileDisplayRequestRef\.current\?\{mobileBackground:true\}/);
  assert.match(panel, /mobileDisplayRequestRef\.current && showCurrentClinicalReview\(text\)/);
});

test("solo la revisión actual o la pantalla se revela explícitamente", () => {
  for (const text of ["muéstrame la evolución", "muéstrame la pantalla", "quiero ver la propuesta"]) assert.equal(showCurrentClinicalReview(text), true);
  for (const text of ["evoluciona la ficha", "no muestres la evolución", "muéstrame la evolución de otra persona", "muéstrame la radiografía"]) assert.equal(showCurrentClinicalReview(text), false);
});

test("el micrófono y el riel revelan la propuesta oculta sin cambiar la atención de destino",()=>{
  const source=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
  const manual=source.slice(source.indexOf("const openManualDictation ="),source.indexOf("// El riel de herramientas"));
  assert.match(manual,/setVoiceBackground\(false\)/);
  assert.match(manual,/if \(!voiceOriginRef.current\) setAmend\(target\)/);
  assert.match(manual,/setOpen\(true\)/);
  assert.doesNotMatch(manual,/setTranscript|resetReview|saveReview/);
  assert.equal(source.match(/openManualDictation\(\)\} data-testid="dictation-open"/g)?.length,2);
  assert.match(source,/openManualDictation\(note \?/);
});
