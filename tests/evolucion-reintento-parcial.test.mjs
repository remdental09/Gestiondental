import test from "node:test";
import assert from "node:assert/strict";
import { QuickEvolutionRequests } from "../lib/quick-evolution-retry.ts";
import { captureQuickSave, checkQuickEvolution } from "../lib/quick-evolution-proof.ts";
import { appendToothHistory, toothHistorySnapshot } from "../app/odontogram-history.ts";

const form = { scope: "prueba", patientId: 1, tooth: 36, target: {kind:"tooth",tooth:36}, date:"2026-12-20",
  input:{kind:"extraccion",reason:"other"}, note:"Caso simulado", status:"Implante" };

function fixture(initial = form, fault = "before:1") {
  const requests = new QuickEvolutionRequests();
  const chart = {teeth:{36:initial.status},surfaces:{},missingReason:{},crowns:{},history:[]};
  const calls = [], reads = [], notes = new Map();
  const state = { active:true, fault, chart, requests, notes, calls, reads, view:null, change:read=>read };
  const interrupt = point => {
    if (state.fault === point) { state.fault = ""; throw Error("Corte simulado"); }
  };
  const effects = {
    current:()=>state.active,
    onNote:()=>{},
    onChart:chart=>{state.view=structuredClone(chart)},
    get:async (_,opts)=>{
      const query=JSON.parse(opts.body);
      reads.push(query);
      assert.equal(query.action,"readQuickEvolution");
      assert.equal(query.resume,true);
      const note=notes.get(query.requestId);
      assert.equal(query.patientId,note.patientId);
      assert.equal(query.expectedBudgetScope,note.expectedBudgetScope);
      const events=chart.history.filter(e=>e.sourceEvolutionId===note.id);
      if(note.status==="anulada")return Response.json({code:"evolution_annulled"},{status:409});
      return Response.json(state.change(structuredClone({note,events,odontogram:chart})));
    },
    persist:async payload=>{
      calls.push(payload);
      if(payload.action==="addNote"){
        const existing=notes.get(payload.requestId);
        if(existing){
          assert.equal(existing.body,payload.body);
          assert.equal(existing.title,payload.title);
          return {note:existing};
        }
        const note={...payload,id:notes.size+1,status:"vigente"};
        notes.set(payload.requestId,note);
        interrupt("after:note");
        return {note};
      }
      const {tooth,sourceEvolutionId,sourceActionId,clinicalDate,historyTitle:title}=payload;
      const index=sourceActionId.split(":")[1];
      interrupt("before:"+index);
      assert.ok(!chart.history.some(event=>event.sourceEvolutionId===sourceEvolutionId && event.sourceActionId===sourceActionId),"envió un paso ya guardado");
      const before=toothHistorySnapshot(chart,tooth);
      let type;
      if(payload.action==="setToothStatus"){type="status";chart.teeth[tooth]=payload.status;}
      else if(payload.action==="setToothMissingReason"){type="missing_reason";chart.missingReason[tooth]=payload.reason;}
      else if(payload.action==="setCrownDetails"){type="crown";chart.crowns[tooth]={material:payload.material,foundation:payload.foundation};}
      else if(payload.action==="setToothSurface"){type="surface";(chart.surfaces[tooth]??={})[payload.surface]=payload.finding;}
      else assert.fail(payload.action);
      appendToothHistory(chart,tooth,type,before,{source:"evolution",sourceEvolutionId,sourceActionId,clinicalDate,title,surface:payload.surface});
      interrupt("after:"+index);
      return {odontogram:structuredClone(chart)};
    }
  };
  state.save=(operation="inicio",overrides={})=>requests.save({...initial,status:chart.teeth[36],...overrides},operation,effects);
  return state;
}

test("explantación parcial: relee la nota original y solo completa la causa de ausencia",async()=>{
  const f=fixture();
  await assert.rejects(f.save(),/Corte simulado/);
  assert.equal(f.chart.teeth[36],"Ausente");
  assert.ok(f.requests.hasNote(form));
  const slot=captureQuickSave("reintento");
  try {
    await f.save("reintento");
    assert.equal(f.notes.size,1);
    assert.match(f.notes.get(f.reads[0].requestId).body,/explantación/);
    assert.deepEqual(f.calls.map(c=>c.action),["addNote","setToothStatus","setToothMissingReason","setToothMissingReason"]);
    assert.equal(f.chart.missingReason[36],"other");
    assert.deepEqual(f.chart.history.map(e=>e.sourceActionId),["evolve:0","evolve:1"]);
    assert.ok(checkQuickEvolution(slot.result(),{note:f.notes.get(slot.result().requestId),events:f.chart.history}).verified);
    assert.equal(f.requests.hasNote(form),false);
  }finally{slot.close()}
});

test("implante y corona: conserva la instalación y el índice de la corona aunque la pieza ya sea un implante",async()=>{
  const f=fixture({...form,status:"Ausente",input:{kind:"implante",status:"Implante",crownMaterial:"Zirconio"}});
  await assert.rejects(f.save(),/Corte simulado/);
  await f.save("corona");
  assert.equal(f.calls.at(-1).sourceActionId,"evolve:1");
  assert.equal(f.calls.at(-1).sourceEvolutionId,1);
  assert.deepEqual(f.chart.crowns[36],{material:"Zirconio",foundation:"implant"});
  assert.equal(f.calls.filter(c=>c.action==="addNote").length,1);
});

test("respuesta perdida de la nota: conserva la solicitud y el texto aunque cambie el estado",async()=>{
  const f=fixture(form,"after:note");
  await assert.rejects(f.save(),/Corte simulado/);
  f.chart.teeth[36]="Ausente";
  await f.save();
  assert.deepEqual(f.calls[0],f.calls[1]);
  assert.equal(f.notes.size,1);
});

test("respuesta perdida antes, durante o después del último paso: no repite marcas y actualiza la vista",async()=>{
  for(const fault of ["before:0","after:0","after:1"]){
    const f=fixture({...form,status:"Sin hallazgos",input:{kind:"obturacion",surfaces:["O","D"],material:"Resina compuesta"}},fault);
    await assert.rejects(f.save(),/Corte simulado/);
    const before=f.calls.length, saved=f.chart.history.length;
    await f.save();
    assert.equal(f.calls.length-before,2-saved);
    assert.equal(f.chart.history.length,2);
    assert.deepEqual(f.view,f.chart);
  }
});

test("una lectura ajena, editada, incompleta o duplicada bloquea el reintento sin nuevas escrituras",async()=>{
  for(const change of [
    r=>{r.note.patientId++},r=>{r.note.body="Editada"},r=>{r.note.requestId="otra"},r=>{r.events=[]},
    r=>{r.events.push(r.events[0])},r=>{r.events[0].tooth=37},r=>{r.events[0].sourceActionId="evolve:1"},
  ]){
    const f=fixture();
    await assert.rejects(f.save(),/Corte simulado/);
    f.change=r=>{change(r);return r};
    await assert.rejects(f.save(),/No pude verificar/);
    assert.equal(f.calls.length,3);
    assert.ok(f.requests.hasNote(form));
  }
});

test("separa ficha, espacio y formulario, y se detiene si cambia la ficha durante la lectura",async()=>{
  const f=fixture();
  await assert.rejects(f.save(),/Corte simulado/);
  for(const delta of [{patientId:2},{scope:"otro"},{target:{kind:"tooth",tooth:37}},{date:"2026-12-19"},{note:"otra"},{input:{kind:"extraccion",reason:"unknown"}}])
    assert.equal(f.requests.hasNote({...form,...delta}),false);
  f.change=r=>{f.active=false;return r};
  await assert.rejects(f.save(),/Cambió la ficha/);
  assert.equal(f.calls.length,3);
});

test("una anulación libera el intento y nunca crea otra evolución automáticamente",async()=>{
  const f=fixture();
  await assert.rejects(f.save(),/Corte simulado/);
  f.notes.values().next().value.status="anulada";
  await assert.rejects(f.save(),/fue anulada/);
  assert.equal(f.requests.hasNote(form),false);
  assert.equal(f.calls.length,3);
});

test("dos clics simultáneos no duplican la operación y un gesto posterior recibe otro identificador",async()=>{
  const f=fixture(form,"");
  const first=f.save();
  await assert.rejects(f.save(),/en curso/);
  await first;
  await f.save("nueva");
  assert.equal(f.notes.size,2);
});
