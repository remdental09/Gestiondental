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
test("la petición visual vale con palabras delante, sin puntuación y en sus formas habituales",()=>{
  for(const input of ["¿Me muestras la evolución?","¿Me la muestras?","Me la puedes mostrar","¿La puedo ver?","Perfecto muéstrame la evolución","Ok gracias muéstramela","Sí muéstramela",
    "Me gustaría ver cómo quedó","Necesito ver la ficha","Quiero que me muestres la evolución","A ver cómo quedó","Muéstrame la ficha cuando puedas","Muéstrame la evolución que no se guardó antes",
    "No hace falta ver la ficha, muéstrame la agenda","Muéstrame la agenda, no hace falta que me muestres la ficha","No me la muestres, muéstrame la agenda"])
    assert.equal(explicitMobileDisplay(input),true,input);
  for(const input of ["Gracias","La paciente dijo que quiero ver la ficha","La paciente preguntó me la puedes mostrar","No quiero que me muestres la ficha","No me la muestres","No hace falta que me la muestres","No necesito verla","Muéstramela. No me la muestres","Registra que necesito ver la radiografía antes de decidir el tratamiento","Si te pido que me muestres la ficha hazlo","Anota: control, registra que quiero ver la evolución","Cuando termines muéstramela",
    "Necesito ver a la paciente el martes","Necesito ver la próxima hora","Agéndame para ver la próxima semana","Hay que ver la oclusión","Se le muestra la radiografía al paciente","Quiero que me leas la evolución","Abre la ficha y dime la última evolución"])
    assert.equal(explicitMobileDisplay(input),false,input);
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

import {MobileRecordScope,withScreenPatient} from "../lib/live-screen.ts";
import {routeLiveContext} from "../lib/live-context-route.ts";

test("dos fichas, la consulta interna no toma el paciente del formulario pendiente",()=>{
  const session = new MobileRecordScope();
  const screen = {patientId:11,section:"Ficha clínica"};
  session.accept(22,4);
  for(const name of ["get_patient_record","list_patient_evolutions","get_dental_chart","read_patient_anamnesis"]){
    const result = session.resolve(name,{},4,screen.patientId);
    assert.equal(result.directId,22);
    assert.equal(withScreenPatient(name,result.args,screen).args.patientId,22);
    assert.ok(session.resolve(name,{patientId:11},4,11).problem);
  }
  assert.equal(screen.patientId,11);
  assert.equal(new MobileRecordScope().resolve("get_patient_record",{},4,11).args.patientId,undefined);
});

test("una selección distinta no autoriza marcar dientes ni evolucionar implícitamente",async()=>{
  const session = new MobileRecordScope();
  session.accept(22,4);
  for(const name of ["mark_teeth","structure_clinical_evolution"]){
    assert.ok(session.resolve(name,{},4,11).problem);
    assert.ok(session.resolve(name,{patientId:11},4,11).problem);
    assert.equal(session.resolve(name,{patientId:22},4,11).problem,undefined);
  }
  const problem=await routeLiveContext("structure_clinical_evolution",{patientId:22},{
    screen:()=>({section:"Ficha clínica",patientId:11}),active:()=>true,blocked:()=>true,
    navigate:()=>assert.fail("Se sustituyó la edición pendiente"),wait:async()=>{}
  });
  assert.match(problem,/Conservé el formulario/);
});

test("cambio de ficha, nueva búsqueda o fallo de identificación invalidan la selección implícita",()=>{
  const session=new MobileRecordScope();
  session.accept(22,4);
  assert.ok(session.resolve("get_patient_record",{},5,33).problem);
  session.reset();
  assert.ok(session.resolve("mark_teeth",{},4,11).problem);
  assert.ok(session.resolve("list_patient_evolutions",{},4,11).problem);
  session.accept(33,5);
  assert.equal(session.resolve("mark_teeth",{},5,33).problem,undefined);
  assert.equal(session.resolve("get_patient_record",{patientId:33},5,33).args.patientId,33);
});
