import assert from "node:assert/strict";
import test from "node:test";
import {learnedControl} from "../lib/niza-learning.ts";
import {validPair,validMark,imageLimit} from "../lib/niza-visual-evidence.ts";
import {audioRetention} from "../lib/niza-audio-incident.ts";
import {ReportQueue,operationReceipt} from "../lib/niza-operation-client.ts";
const now=Date.now(),id=crypto.randomUUID();
const target={section:"Inicio",tab:"",query:"visor radiográfico",context:"",tool:"find_ui_element"};
const mark={label:"Imaginología",x:.2,y:.7,frame:"before"};
const lesson={...target,...mark,id,at:now};
const event={id,at:now,flow:crypto.randomUUID(),build:now-1000,platform:"pc",browser:"chrome",mode:"hands",
  tool:"stall_find_ui_element",result:"retry_ok",signal:"ui_missing",ms:500,requested:0,confirmed:0,checked:null,points:[{stage:"video_on",code:"ok",ms:0}]};

test("enseñanza visual: coincidencia local única, sin ambigüedad ni acciones destructivas",()=>{
  assert.equal(learnedControl([lesson],{...target,query:"VISOR radiografico"},now),mark.label);
  for(const patch of [{tab:"otra"},{context:"otra"},{section:"Agenda"},{tool:"type_text"},{query:"visor"}])
    assert.equal(learnedControl([lesson],{...target,...patch},now),undefined);
  for(const lessons of [[lesson,{...lesson,label:"Otro"}],[{...lesson,label:"Eliminar"}],[{...lesson,at:now-audioRetention}],[]])
    assert.equal(learnedControl(lessons,target,now),undefined);
});
test("la anotación rechaza coordenadas ajenas, identificadores y etiquetas vacías",()=>{
  assert.equal(validMark(mark),true);
  for(const patch of [{x:1.5},{y:-1},{x:NaN},{label:"12345678"},{label:"ejemplo@correo.cl"},{label:" "},{frame:"otro"}])
    assert.equal(validMark({...mark,...patch}),false);
});
test("solo imágenes acotadas asociadas a rescate de escritorio con video activo",()=>{
  const before="data:image/jpeg;base64,/9j/"+ "A".repeat(170);
  const pair={...target,event,before};
  assert.ok(validPair(pair));
  for(const patch of [{mode:"text"},{platform:"android"},{points:[]},{result:"running"},{tool:"click"}])
    assert.ok(!validPair({...pair,event:{...event,...patch}}));
  for(const after of ["data:image/svg+xml,abc",before+"A".repeat(imageLimit),"<img>"])
    assert.ok(!validPair({...pair,after}));
});
test("un rescate exitoso también espera el acuse de la operación exacta",async()=>{
  const q=new ReportQueue(async batch=>batch.map(({id,result})=>({id,result})));
  q.push(event);assert.equal(await operationReceipt(event),true);q.stop();
});

import {incidentVault} from "../lib/niza-audio-vault.ts";
import {visualDayEnd} from "../lib/niza-visual-evidence.ts";
test("jornada visual en Chile sin extender permisos anteriores o de audio",async()=>{
  const start=Date.parse("2026-12-27T10:00Z");
  const args=[{},crypto.randomUUID(),"a".repeat(64)];
  const day=await incidentVault(...args,visualDayEnd),legacy=await incidentVault(...args);
  const g=await day.arm(start),old=await legacy.arm(start);
  assert.equal(g.until,Date.parse("2026-12-28T03:00Z"));
  assert.equal(visualDayEnd(Date.parse("2026-07-13T12:00Z")),Date.parse("2026-07-14T04:00Z"));
  assert.ok(await day.authorized(g.grant,g.until-1));
  assert.ok(!await day.authorized(g.grant,g.until));
  assert.ok(!await legacy.authorized(g.grant,start));
  assert.ok(!await day.authorized(old.grant,start));
  assert.ok(!await legacy.authorized(old.grant,start+1800000));
});
