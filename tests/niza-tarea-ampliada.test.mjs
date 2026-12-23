import test from "node:test";
import assert from "node:assert/strict";
import { MAX_TASK_STEPS, liveTaskFunctions } from "../lib/live-task-tools.ts";
import { executeTaskRow, parseTaskRows, TaskProgress } from "../lib/live-task-sequence.ts";

const row = (args = {}) => parseTaskRows([{accion:"pulsar",en:"Abrir",...args}])[0];
const active = () => true;
const settle = async () => {};
const ok = {done:true,message:"ok"};

test("una sola definición limita ambos flujos y admite secuencias de 48 pasos", () => {
  const tool=liveTaskFunctions[0].parameters.properties.pasos;
  assert.equal(tool.maxItems,MAX_TASK_STEPS);
  assert.equal(MAX_TASK_STEPS,48);
  assert.ok(tool.items.properties.accion.enum.includes("mostrar"));
  const actions=Array.from({length:48},(_,i)=>({accion:"comprobar",en:"Control "+i}));
  assert.equal(parseTaskRows(actions).length,48);
  assert.match(parseTaskRows([...actions,actions[0]]),/48 pasos/);
  assert.match(parseTaskRows([...actions.slice(0,47),{accion:"escribir",en:"Nombre"}]),/paso 48/);
});

test("una orden inválida o truncada se rechaza entera antes de empezar",()=>{
  for(const invalid of [null, [], {accion:"inventada"}, {accion:"pulsar",en:""}, {accion:"escribir",valor:"a".repeat(2001)},
    {accion:"pulsar",contexto:123}, {accion:"elegir",valor:"b".repeat(121)}, {accion:"comprobar",esperado:"otro"}])
    assert.equal(typeof parseTaskRows([invalid===null?null:Array.isArray(invalid)?invalid:{en:"Campo",...invalid}]),"string");
  assert.equal(parseTaskRows([{accion:"escribir",en:"Nota",valor:"Una línea\nOtra línea"}])[0].valor,"Una línea\nOtra línea");
});

test("mostrar desplaza sin pulsar y contexto llega al control exacto",async()=>{
  const calls=[];
  const run=async (...args)=>{calls.push(args);return ok};
  for(const accion of ["mostrar","pulsar","doble_clic","escribir","elegir"])
    await executeTaskRow(row({accion,contexto:"Fila B",valor:"Prueba"}),false,run,active,settle);
  assert.deepEqual(calls.map(c=>c[0]),["scroll_to_element","click","click","type_text","choose_option"]);
  assert.ok(calls.every(c=>c[1].context==="Fila B"));
  assert.equal(calls[0][1].query,"Abrir");
  assert.equal(calls[2][1].double,true);
});

test("tras una escritura y una pantalla lenta solo repite la lectura",async()=>{
  const calls=[];
  const result=await executeTaskRow(row({accion:"escribir",valor:"Texto",esperado:"Vista previa"}),false,async (name,args)=>{
    calls.push(name);
    if(name==="look_at_screen"){assert.equal(args.expect,"Vista previa");return {...ok,verified:calls.length===3}}
    return ok;
  },active,settle);
  assert.ok(result.verified);
  assert.deepEqual(calls,["type_text","look_at_screen","look_at_screen"]);
});

test("un resultado ausente o tapado no permite avanzar ni repetir el clic",async()=>{
  for(const check of [{verified:false},{verified:true,onScreen:false},{}]){
    let clicks=0;
    const result=await executeTaskRow(row({esperado:"Resultado"}),true,async (name,_,approved)=>{
      if(name==="click"){clicks++;assert.equal(approved,true);return {...ok,pressed:true}}
      return {...ok,...check};
    },active,settle);
    assert.equal(clicks,1);
    assert.equal(result.done,false);
    assert.equal(result.verified,false);
  }
});

test("se detiene por cambio de ficha durante el paso o antes de releer",async()=>{
  for(const phase of ["antes","durante","espera"]){
    let current=phase!=="antes", count=0;
    const result=await executeTaskRow(row({esperado:"Listo"}),false,async name=>{
      count++;if(phase==="durante")current=false;
      return name==="click"?ok:{...ok,verified:false};
    },()=>current,async()=>{current=false});
    assert.ok(result.cancelled);
    assert.equal(count,{antes:0,durante:1,espera:2}[phase]);
  }
});

test("una confirmación pendiente o un clic incierto detiene la verificación siguiente",async()=>{
  for(const answer of [{done:false,needsVoiceConfirmation:true},{done:true,verified:false},{done:false,pressed:false}]){
    const calls=[];
    const result=await executeTaskRow(row({esperado:"Guardado"}),false,async name=>{calls.push(name);return answer},active,settle);
    assert.deepEqual(calls,["click"]);assert.equal(result,answer);
  }
});

test("el planificador detecta ciclos de dos o más pantallas sin bloquear un campo que cambió",()=>{
  const progress=new TaskProgress();
  const select={do:"choose",label:"Material",option:"Zirconio"};
  assert.ok(progress.advance({tooth:36,material:""},select));
  assert.ok(progress.advance({tooth:36,material:"Zirconio"},{do:"date"}));
  assert.ok(progress.advance({tooth:37,material:""},select));
  assert.equal(progress.advance({tooth:36,material:""},select),false);
});

test("una corrección clínica invalida el sí anterior y vuelve a revisión sin ejecutar la lista de clics",async()=>{
  const { nextTaskStep }=await import("../lib/niza-task-plan.ts");
  const { askVoiceConfirmation,takeVoiceConfirmation }=await import("../lib/live-voice-confirm.ts");
  const review={text:"Pieza FDI 2.5, mesial y oclusal"};
  const question=askVoiceConfirmation("complete_task",{caras:"mesial y oclusal"},review.text);
  const approved=takeVoiceConfirmation("complete_task",{caras:"oclusal",confirmationId:question.confirmationId});
  assert.equal(approved,false);
  assert.equal(nextTaskStep({review}, {}, new Set(), review.text,approved).do,"back");
});
