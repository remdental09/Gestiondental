import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blockCalendarTargets, projectAgendaBlock } from "../lib/agenda-block-calendar.ts";
const base={id:8,boxId:null,professionalId:11,day:"2099-11-20",start:"00:00",end:"24:00",repeat:"daily",until:"2099-11-26",reason:"Motivo privado",note:"Nota privada",excludedDays:["2099-11-22"]};
test("Google: se proyectan solo los días activos, con identificador estable y sin motivos privados",async()=>{
 const events=await projectAgendaBlock("space-a",base,base.day,base.until);
 assert.equal(events.length,6);
 assert.deepEqual(events[0].event.start,{date:"2099-11-20"});
 assert.deepEqual(events[0].event.end,{date:"2099-11-21"});
 assert.equal(events.some(e=>e.day==="2099-11-22"),false);
 assert.doesNotMatch(JSON.stringify(events),/Motivo privado|Nota privada/);
 assert.equal(events[0].event.transparency,"opaque");
 assert.equal(events[0].event.visibility,"private");
 assert.match(events[0].eventId,/^[0-9a-v]{5,1024}$/);
 assert.equal((await projectAgendaBlock("space-a",{...base,reason:"Otro"},base.day,base.until))[0].eventId,events[0].eventId);
 assert.notEqual((await projectAgendaBlock("space-b",base,base.day,base.until))[0].eventId,events[0].eventId);
 const partial=await projectAgendaBlock("space-a",{...base,start:"18:00",end:"24:00"},base.day,base.day);
 assert.deepEqual(partial[0].event.end,{dateTime:"2099-11-21T00:00:00",timeZone:"America/Santiago"});
});
test("Google: destino explícito, sin bloquear calendarios de otros profesionales o por box",()=>{
 const a={accountId:"a",calendarId:"cal-a",professionalId:11,enabled:true,writable:true};
 const b={...a,accountId:"b",calendarId:"cal-b",professionalId:12};
 const off={...a,calendarId:"off",enabled:false};
 const read={...a,calendarId:"read",writable:false};
 assert.deepEqual(blockCalendarTargets(base,[a,b,off,read]),[a]);
 assert.deepEqual(blockCalendarTargets({...base,professionalId:null},[a,b,off,read]),[a,b]);
 assert.deepEqual(blockCalendarTargets({...base,boxId:5,professionalId:null},[a,b]),[]);
});
test("próximo control conserva el profesional y comprueba el bloqueo en la misma escritura",()=>{
 const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
 const route=read("app/api/controles/route.ts"), core=read("app/control-agenda.ts"), page=read("app/page.tsx");
 assert.match(route,/getProfessional\(s.user.userId, selectedProfessional\)/);
 assert.match(route,/professionalId: professional\?\.id \?\? null/);
 assert.match(core,/agendaBlockWriteGuard\(ownerId, \{ day: control.dueOn/);
 assert.match(core,/WHERE \$\{guard.sql\} RETURNING id/);
 assert.match(core,/error: AGENDA_BLOCK_RACE_ERROR/);
 assert.match(page,/scheduleNewControl\(\{[^\n]*professionalId:newAppt.professionalId/);
});
