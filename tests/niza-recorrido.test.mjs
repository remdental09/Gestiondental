import test from "node:test";
import assert from "node:assert/strict";
import { desktopPlan, destination, openTaskModule, TaskMemory } from "../lib/niza-desktop-task.ts";
import { executeTaskRow, parseTaskRows } from "../lib/live-task-sequence.ts";

import { readFileSync } from "node:fs";
import { DESKTOP_QUIET_VOICE_AVAILABLE, QuietQuestions, clarification, requiredQuestion } from "../lib/niza-quiet-voice.ts";

test("el piloto silencioso permanece oculto; su implementación descarta el audio antes de enlazar reproductor o amplificador",()=>{
  const read = path => readFileSync(new URL("../"+path, import.meta.url),"utf8");
  const desktop=read("components/niza-desktop-task.tsx"), panel=read("components/gpt-live-panel.tsx");
  assert.doesNotMatch(desktop,/<(?:input|textarea)|Ejecutar sin voz/);
  assert.match(desktop,/onClick=\{start\}/);
  assert.equal(DESKTOP_QUIET_VOICE_AVAILABLE,false);
  assert.match(panel,/DESKTOP_QUIET_VOICE_AVAILABLE && wakeDevice === "desktop"[\s\S]*?<NizaDesktopTask/);
  assert.match(panel,/quietRequested.current = true; void startSession\(\)/);
  assert.match(panel,/let quiet = DESKTOP_QUIET_VOICE_AVAILABLE && desktopVoice && quietRequested.current/);
  assert.match(panel,/if \(!DESKTOP_QUIET_VOICE_AVAILABLE\) localStorage.removeItem\("gd-niza-quiet-voice"\);\s*else if \(trigger === "wake"\) quiet = localStorage.getItem/);
  const audio=panel.slice(panel.indexOf("voicePeer.ontrack"),panel.indexOf("const handledCalls"));
  assert.match(audio,/if \(quiet\)[\s\S]*event.track.enabled = false;\s*return;[\s\S]*bindVoiceOutput/);
  assert.match(read("app/api/live/session/route.ts"),/startupSeeded = input.startupVersion === 1 && !quiet/);
});

test("se oyen aclaraciones y confirmaciones, no saludos, informes ni ofrecimientos",()=>{
  for(const text of ["Hola, ¿en qué puedo ayudarte?", "Voy a revisar.", "Guardado. ¿Algo más?", "¿Quieres que lo imprima?", "¡Listo!", "¿Cómo estás?"])
    assert.equal(clarification(text),"");
  assert.equal(clarification("Un segundo. ¿En qué box?"),"¿En qué box?");
  assert.equal(clarification("¿Cuál de las dos fichas?"),"¿Cuál de las dos fichas?");
  assert.equal(requiredQuestion('{"done":true,"message":"Listo","question":"¿Algo más?"}'),"");
  assert.equal(requiredQuestion('{"nextQuestion":"¿Qué fecha?"}'),"¿Qué fecha?");
  const prompt="Pieza 2.5, cara mesial. ¿La guardo?";
  assert.equal(requiredQuestion(JSON.stringify({question:prompt,needsVoiceConfirmation:true})),prompt);
});

test("la pregunta no se duplica por deltas, cierre y herramienta, el micrófono vuelve al terminar",async t=>{
  // Avanzar cada temporizador evita que la carga del ejecutor retrase el quinto intento.
  t.mock.timers.enable({apis:["setTimeout"]});
  const spoken=[],gate=[],shown=[];
  const synth={getVoices:()=>[{localService:true,lang:"es-CL"}],speak:u=>spoken.push(u),cancel(){}};
  globalThis.window={speechSynthesis:synth};
  globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
  t.after(()=>{delete globalThis.window;delete globalThis.SpeechSynthesisUtterance});
  const voice=new QuietQuestions(()=>gate.push(voice.speaking),q=>shown.push(q));
  voice.newTurn();
  voice.output("¿Para qué ",false);voice.output("fecha?",false);
  voice.ask("¿Para qué fecha?");
  voice.output("¿Para qué fecha?",true);
  spoken[0].onend();
  assert.deepEqual(gate,[true,false]);
  voice.newTurn();
  voice.output("¿Qué pieza?",true);
  t.mock.timers.tick(175);
  assert.deepEqual(spoken.map(u=>u.text),["¿Para qué fecha?","¿Qué pieza?"]);
  voice.stop();
  assert.equal(voice.speaking,false);
  synth.getVoices=()=>[{localService:false,lang:"es-CL"}];
  voice.newTurn();
  voice.ask("¿Qué material?");
  for(let i=0;i<4;i++)t.mock.timers.tick(160);
  assert.equal(shown.at(-1),"¿Qué material?");
  t.mock.timers.tick(160);
  assert.match(shown.at(-1),/Responde por voz/);
  assert.equal(spoken.length,2);
});

test("recorrido hablado interpreta hasta 48 órdenes completas sin aceptar escrituras ni mezclar fichas", () => {
  const rows = desktopPlan("Niza, abre Evoluciones, luego abre Presupuestos y abre Pagos.", 7);
  assert.deepEqual(rows.map(x => destination(x.en, 7).tab), ["evoluciones","presupuestos","pagos"]);
  assert.deepEqual(desktopPlan("Ve a Agenda\nMuestra Hoy\nComprueba Hoy").map(x => x.accion), ["abrir","mostrar","comprobar"]);
  assert.equal(destination("Pagos").kind,"section");
  assert.equal(destination("Pagos",7).patientId,7);
  assert.equal(desktopPlan(Array(48).fill("abre Agenda").join("\n")).length,48);
  for(const order of ["abre Agenda\nGuardar", "abre Configuración", "Abre Agenda y borra todo", Array(49).fill("abre Inicio").join("\n")])
    assert.equal(typeof desktopPlan(order),"string");
  assert.equal(typeof desktopPlan("abre Agenda",7),"string");
  assert.equal(typeof parseTaskRows([{accion:"abrir",en:"Pagos",valor:"texto"}]),"string");
});

test("abre una vez y espera la pestaña concreta, sin inferir éxito del permiso",async()=>{
  let count=0, ticks=0, patientId=7;
  const access={screen:()=>({patientId,tab:ticks>=4?"Pagos":"Evoluciones"}),navigate:()=>{count++;return {shown:true}},blocked:()=>false};
  const open=()=>openTaskModule(destination("Pagos",7),access,()=>true,async()=>{ticks++});
  assert.ok((await open()).verified);
  assert.equal(ticks,4);
  await open();
  assert.equal(count,1);
  patientId=9;
  assert.equal((await open()).done,false);
  access.blocked=()=>true;
  const before=count;
  assert.equal((await open()).done,false);
  assert.equal(count,before);
});

test("continuación de un uso, ligada al espacio, paciente y vista y sin escrituras pendientes",()=>{
  const memory=new TaskMemory(), rows=desktopPlan("Abre Evoluciones\nAbre Pagos",7);
  const pause=()=>memory.pause("A",7,"Evoluciones",1,rows);
  const id=pause();
  assert.equal(memory.take(id,"A",7,"Evoluciones").next,1);
  assert.equal(memory.take(id,"A",7,"Evoluciones"),undefined);
  for (const args of [["B",7,"Evoluciones"],["A",9,"Evoluciones"],["A",7,"Pagos"]])
    assert.equal(memory.take(pause(),...args),undefined);
  assert.equal(memory.pause("A",7,"Evoluciones",1,[...rows,{accion:"pulsar"}]),undefined);
  const expired=pause(), now=Date.now;
  try { Date.now=()=>now()+601000;assert.equal(memory.take(expired,"A",7,"Evoluciones"),undefined); }
  finally { Date.now=now; }
});

test("una lectura fallida y otra tapada se recuperan sin duplicar el clic",async()=>{
  let clicks=0, reads=0;
  const [row]=parseTaskRows([{accion:"pulsar",en:"Vista",esperado:"Total"}]);
  const result=await executeTaskRow(row,false,async name=>{
    if(name==="click"){clicks++;return {done:true}}
    if(++reads===1)throw Error("transitorio");
    return {done:true,verified:true,onScreen:reads===3};
  },()=>true,async()=>{});
  assert.equal(result.done,true);assert.equal(clicks,1);assert.equal(reads,3);
});
