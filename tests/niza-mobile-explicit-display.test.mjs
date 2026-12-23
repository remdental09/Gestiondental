import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {explicitMobileDisplay, MOBILE_DISPLAY_INSTRUCTION} from "../lib/live-show-phrase.ts";
const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");

test("mostrar requiere una orden expresa, no una tarea ni una consulta",()=>{
  for(const input of ["Agéndame mañana a las 10","Hazme una receta","Crea el certificado","Envía la receta","¿Qué tengo mañana?","Revisa la agenda","Abre un presupuesto nuevo","Guarda la evolución","Sí","No me muestres la agenda","Agenda y no me muestres nada","Muéstrame la agenda sin mostrar la ficha","El paciente dijo muéstrame la agenda"])
    assert.equal(explicitMobileDisplay(input),false,input);
  for(const input of ["Muéstrame la receta","Niza, muéstrame el certificado","Muéstrame la agenda","Quiero ver la ficha","Abre la agenda","Agéndame mañana y muéstrame la agenda","Muéstramelo en pantalla","¿Puedes mostrarme la receta?","Pasa a la agenda","Ahora enséñame lo que hiciste"])
    assert.equal(explicitMobileDisplay(input),true,input);
});
test("voz y texto registran la autorización desde el usuario y no desde el modelo",()=>{
  assert.match(panel,/utteranceRef\.current=text\.slice\(-600\);\s*mobileDisplayRequestRef\.current=explicitMobileDisplay\(text\)/);
  assert.match(panel,/mobileDisplayRequestRef\.current=explicitMobileDisplay\(said\)/);
  assert.match(panel,/mobileDisplayRequestRef\.current=false;\s*if \(mobileSession && floating/);
  assert.match(panel,/item\.name === "show_app" && mobileSession && !mobileDisplayRequestRef\.current/);
  assert.match(panel,/isMobilePhoneBrowser\(\) && !mobileDisplayRequestRef\.current\) return/);
});
test("el teléfono no abre agenda automáticamente; conserva contexto interno y la política de escritorio",()=>{
  assert.match(panel,/liveNavigationNames\.has\(item\.name\) && mobileSession && !mobileDisplayRequestRef\.current && \(item\.name !== "open_patient_record" \|\| !launcherRef\.current\)/);
  assert.match(panel,/nizaModeRef\.current === "pantalla" && !taskStop && !retryReasoning && !engineCall && !mobileSession/);
  assert.match(panel,/new NizaTextChannel\(mobileSession \? "manos" : nizaModeRef\.current\)/);
  assert.match(panel,/DICTATION_HANDOFF_ENABLED&&\(!mobileSession\|\|mobileDisplayRequestRef\.current\)/);
  assert.match(MOBILE_DISPLAY_INSTRUCTION,/Nunca llames show_app solo porque terminaste una operación/);
});

import {displayGate, internalRecordResult} from "../lib/live-display-gate.ts";
import {operationPhase} from "../lib/live-orchestrator.ts";

test("móvil separa el acceso interno de la petición de ver la ficha",()=>{
  const gate=(latest,mobile=true)=>displayGate({mobile,latest,atCall:"",sameTurn:true});
  for(const text of ["Abre la ficha","Niza, ábreme la ficha y dime la última evolución","Accede a la ficha",
    "Abre la ficha y lee su anamnesis","No me muestres la ficha, coméntamela","Abre la ficha sin mostrarla"]){
    assert.equal(gate(text).allowed,false,text);
    assert.equal(gate(text,false).allowed,true,text);
  }
  for(const text of ["Muéstrame la ficha","Quiero verla","Abre la ficha en pantalla","Abre la ficha y muéstramela"])
    assert.equal(gate(text).allowed,true,text);
  assert.equal(displayGate({mobile:true,latest:"Lee su ficha",atCall:"Muéstrame la ficha",sameTurn:false}).allowed,false);
});
test("acceso a la ficha exacta en manos libres es una consulta verificada y no un error de vista",()=>{
  const result=internalRecordResult(15,15,true);
  assert.equal(result.internalAccess,true);
  assert.equal(result.displayed,false);
  assert.equal(result.patientId,15);
  assert.equal(operationPhase(result),"observed");
  for(const rejected of [internalRecordResult(15,16,true),internalRecordResult(15,undefined,true),internalRecordResult(15,15,false),internalRecordResult(0,0,true)])
    assert.equal(operationPhase(rejected),"failed");
  assert.equal(operationPhase({shown:false}),"failed");
  assert.match(panel,/visibleAction && !displayAllowed && !internalRecord/);
  assert.match(panel,/launcherRef\.current && !hasPendingWork\(\) && navigateRef\.current/);
});
