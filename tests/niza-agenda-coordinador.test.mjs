import test from "node:test";
import assert from "node:assert/strict";
import {agendaIntent,agendaRoute,agendaPermit} from "../lib/niza-agenda-route.ts";
import {engineForOrder} from "../lib/niza-order-guide.ts";
import {nextReasoning} from "../lib/live-adaptive-reasoning.ts";
import {liveAgendaAuditKind} from "../lib/live-agenda-role.ts";
import {runCommand} from "../app/niza-command.ts";

// iPhone, 30 dic 09:22–09:25 Chile. Solo herramientas, resultado, señal y ms.
// Las frases de control son independientes de la traza técnica.
const sequence=[
  ["manage_clinic_operations","read","none",1190],
  ["list_agenda_blocks","failed","unknown",65],
  ["list_agenda_blocks","read","none",2908],
  ["get_screen_state","read","none",10],
  ["open_agenda_date","empty","none",5594],
  ["look_at_screen","executed","none",23],
  ["press_button","blocked","ui_many",290],
  ["manage_clinic_operations","read","none",5],
  ["select_engine","executed","none",2440],
  ["remove_agenda_block","verified","none",6049],
  ["preview_agenda_block","ready","none",4304],
  ["create_agenda_block","verified","none",2295],
  ["list_agenda_blocks","read","none",756],
  ["preview_agenda_block","ready","none",4476],
  ["create_agenda_block","retrying","none",2],
  ["create_agenda_block","waiting","none",8],
  ["create_agenda_block","verified","none",2925]
];
const today="2026-12-30",day="2026-12-31",words="Desbloquea mañana";
test("desvío visual hasta ui_many y reintento después de preparar el bloqueo",()=>{
  const end=sequence.findIndex(x=>x[2]==="ui_many");
  assert.equal(end,6);
  for(const [name] of sequence.slice(3,end+1)){
    const route=agendaRoute(name,"{}",words,today);
    assert.equal(route.day,day);
    assert.equal(route.intent,"remove");
    assert.equal(agendaRoute(name,"{}","Muéstrame la agenda y desbloquea mañana",today),undefined);
  }
  for(const [name] of sequence.filter(x=>x[0]==="preview_agenda_block"||x[0]==="list_agenda_blocks"))
    assert.equal(nextReasoning(name,'{"ready":true}',"medium"),"medium");
  for(const [name] of sequence.filter(x=>x[1]==="verified"))
    assert.equal(agendaRoute(name,"{}",words,today),undefined);
});
test("gestión reconoce las tres órdenes y respeta navegación y contexto clínico",()=>{
  for(const [text,intent] of [[words,"remove"],["Bloquea el jueves","create"],["Cambia el motivo del bloqueo","edit"]]){
    assert.equal(agendaIntent(text),intent);
    assert.equal(engineForOrder(text),"gestion");
  }
  for(const text of ["Abre la agenda","Desbloquea el teléfono","Cambia el bloqueo mandibular"])
    assert.equal(agendaRoute("press_button","{}",text,today),undefined);
});
test("la autorización precede al envío y distingue edición de alta",async()=>{
  const name="create_agenda_block",edit={day,boxName:"Box A",start:"09:00",end:"10:00",previewToken:"p",repeat:"none",editBlockId:1,editRevision:"v"};
  assert.equal(agendaPermit(name,edit,"direct"),true);
  for(const patch of [{editRevision:""},{previewToken:""},{repeat:"weekly"},{editBlockId:0}]){
    const res=await runCommand(name,{...edit,...patch},()=>assert.fail("no debe despachar"));
    assert.equal(res.body.agendaAuthorized,false);
  }
  const remove={day,blockId:1,revision:"v",removeScope:"series",repeat:"weekly"};
  assert.equal(agendaPermit("remove_agenda_block",remove,"direct"),false);
  assert.equal(agendaPermit("remove_agenda_block",remove,"confirmed"),true);
  assert.equal(agendaPermit(name,edit,["direct"]),false);
  assert.equal(liveAgendaAuditKind(name,{edited:true,saved:true,verified:true}),"niza.agenda.edit_agenda_block");
});
