import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { molar16State, markFaces, readMesh } from "../lib/molar16.ts";
import { hasUnsavedTyping } from "../lib/live-cleanup.ts";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const asset = name => readFileSync(new URL("../public/dientes/16/" + name, import.meta.url));
const mesh = n => readMesh(Uint8Array.from(asset("mesh" + n + ".bin")).buffer);
const state = surfaces => molar16State(16, "Sin hallazgos", surfaces, false);
const resin = {condition:"restored", restorationMaterial:"Resina compuesta", restorationStage:"definitive"};
const lesion = {condition:"caries", depth:"dentina_profunda"};

test("1.6 se elige por FDI. Otras piezas, estados generales y capas especiales conservan su vista", () => {
  for (let fdi=11;fdi<=85;fdi++) {
    if (fdi !== 16) assert.equal(molar16State(fdi,"Sin hallazgos",{O:lesion},false), null);
  }
  for (const status of ["Corona","Ausente","Implante","Sin erupcionar","Endodoncia terminada","Exfoliado","Fractura"]) {
    assert.equal(molar16State(16,status,{O:lesion},false),null);
  }
  assert.equal(molar16State(16,"Sin hallazgos",{},true),null);
  assert.deepEqual(state({O:{condition:"not_examined"}}),{model:1,layers:[]});
});

test("los seis modelos y sus vistas de estudio respetan superficie, profundidad y material", () => {
  const examples = [{}, {O:lesion}, {M:lesion}, {M:resin,O:resin,D:resin},
    {O:{...resin,restorationMaterial:"Amalgama"}}, {O:{...lesion,depth:"pulpar"}}];
  for (const [i,data] of examples.entries()) {
    const model = i+1;
    assert.deepEqual(state(data),{model,layers:[]});
    assert.ok(mesh(model).byteLength>0);
    assert.equal(asset("thumb"+model+".webp").toString("ascii",8,12),"WEBP");
    for (const name of ["card","studio"]) assert.equal(asset(name+model+".jpg").readUInt16BE(),0xffd8);
  }
  assert.ok(mesh(7).byteLength>0);
  assert.throws(()=>readMesh(new ArrayBuffer(7)));
  assert.throws(()=>readMesh(mesh(1).slice(0,-1).buffer));
  const bad = mesh(1);
  bad.fill(255,-2);
  assert.throws(()=>readMesh(bad.buffer));
});

test("no inventa una MOD, compromiso pulpar ni profundidad mesial al cambiar la fecha o el material", () => {
  for (const sample of [{O:resin},{M:resin,D:resin,O:{...resin,restorationStage:"provisional"}},
    {O:{condition:"restored"}},{M:{condition:"caries"}},{O:{condition:"caries",icdas:2}},
    {P:{...lesion,depth:"pulpar"}},{O:resin,V:lesion},{O:{...lesion,depth:"esmalte"}},
    {O:{...resin,restorationMaterial:"Vidrio ionómero"}, P:{condition:"sealant"}}]) {
    const copy = structuredClone(sample);
    const current = state(sample);
    assert.equal(current.model,1);
    assert.deepEqual(Object.fromEntries(current.layers.map(l=>[l.face,l.finding])),copy);
    assert.deepEqual(sample,copy);
  }
  assert.deepEqual(state({}),{model:1,layers:[]});
});

test("las cinco caras no se pisan, no cambian geometría ni contaminan la referencia sana", () => {
  const original=mesh(1);
  const all=Object.fromEntries([..."MDPVO"].map(face => [face,lesion])), seen=new Set();
  const layers=state(all).layers;
  assert.equal(layers.length,5);
  const countVertices=new Uint32Array(original.buffer,0,1)[0];
  for (const face of ["M","D","P","V","O"]) {
    for(const mask of ["inc","cav","rest","sell"]) assert.equal(asset(mask+"-"+face+".webp").toString("ascii",8,12),"WEBP");
    const marked=markFaces(original,layers.filter(layer=>layer.face===face));
    let count=0;
    for(let i=8;i<8+16*countVertices;i+=16){
      if(!marked[i+15])continue;
      assert.ok(!seen.has(i));
      seen.add(i);count++;
      assert.deepEqual(marked.subarray(i,i+9),original.subarray(i,i+9));
    }
    assert.ok(count>100);
  }
  const combined=markFaces(original,state(all).layers);
  for(const i of seen)assert.ok(combined[i+15]);
  assert.deepEqual(original,mesh(1));
});

test("Niza puede cerrar tras cambiar la opacidad, conserva los borradores y los otros campos", () => {
  const field = name => ({value:"17", getAttribute:k=>k==="type"?"range":k===name?"":null});
  const modal = (fields, dirty=null) => ({getAttribute:k=>k==="data-live-dirty"?dirty:null,querySelectorAll:()=>fields});
  const alpha = field("data-molar16-opacity");
  assert.equal(hasUnsavedTyping(modal([alpha])),false);
  assert.ok(hasUnsavedTyping(modal([alpha,{value:"medición"}])));
  assert.ok(hasUnsavedTyping(modal([alpha],"true")));
  assert.ok(hasUnsavedTyping(modal([field("otro")])));
});

test("el visor conserva la vía de Niza, controles por pasos y la separación de ejemplos y ficha", () => {
  const ui=source("components/molar16-viewer.tsx"), chart=source("components/odontogram.tsx");
  for(const text of ["data-live-double","molar16-mobile","onDoubleClickCapture","onClickCapture","data-tooth-cell"])assert.ok(chart.includes(text));
  for(const text of ["data-molar16-opacity","Girar 360°","Acercar","Alejar","Volver a ficha","No modifican la ficha","Mesial","Palatina","Oclusal"])assert.ok(ui.includes(text));
  assert.doesNotMatch(ui,/onSetStatus|onSetSurface|onSave|localStorage|sessionStorage|\/api\//);
  assert.match(ui,/import\("@\/lib\/molar16-engine.js"\)/);
  assert.match(source("docs/PROJECT_STATE.md"),/Brecha de cobertura pendiente en voz y chat para orientar el modelo/);
});
