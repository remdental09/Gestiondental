import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { continuesEvolution, engineForOrder, orderGuide } from "../lib/niza-order-guide.ts";
import { lastVisit, visitForDictation } from "../lib/niza-last-visit.ts";

const now = "2026-12-23T14:30:00Z";
const visit = { patientId: 4, appId: 5, calendarId: null, instant: null, cancelled: 0, status:"atendida", day:"2026-12-10", time:"10:00" };
const find = (rows, declined=[]) => lastVisit(rows,4,new Set(declined),now);
test("evolución pendiente se resuelve desde clínica aunque se mencione la agenda",()=>{
  const order="Haz la evolución de su última cita";
  assert.equal(engineForOrder(order),"clinico");
  assert.match(orderGuide(order,"Inicio"),/lastVisit/);
  assert.equal(engineForOrder("Busca en agenda y dicta la evolución del último control"),"clinico");
  assert.equal(engineForOrder("Reagenda su última cita"),"gestion");
});
test("el día de su última cita retoma la orden previa de evolución sin cambiar de motor",()=>{
  const previous=["Haz la evolución pendiente de este paciente"];
  assert.equal(continuesEvolution("Anda al día de su última cita",previous),true);
  assert.equal(continuesEvolution("Anda al día de su última cita",[]),false);
  assert.equal(continuesEvolution("Reagenda su última cita",previous),false);
});
test("descarta horas futuras, otros pacientes, cancelaciones, inasistencias y rechazos",()=>{
  const later={...visit,day:"2026-12-23"};
  assert.equal(find([visit,...["inasistida","cancelada","reagendada"].map(status=>({...later,status})),
    {...later,cancelled:1},{...later,patientId:3},{...later,appId:9},{...later,calendarId:12},
    {...later,time:"11:31"},{...later,day:"2026-12-24"}],[-9,12]).clinicalDate,visit.day);
});
test("no sustituye una fecha incierta por hoy ni por otra cita anterior",()=>{
  for(const rows of [[],[visit,{...visit,time:"12:00"}],...[ "confirmada","agendada","ingresada","en_espera"].map(status=>[visit,{...visit,day:"2026-12-11",status}])]){
    assert.ok(find(rows).nextQuestion);
    assert.equal(find(rows).clinicalDate,undefined);
  }
  assert.equal(find([{...visit,instant:"2026-12-16T01:30:00Z"}]).clinicalDate,"2026-12-15");
});
test("el dictado conserva fecha y ficha, no crea un duplicado ni suma a un ID ajeno",()=>{
  const result={...find([visit]),patientId:4,evolutionIds:[]};
  assert.equal(visitForDictation(result,4).clinicalDate,visit.day);
  assert.ok(visitForDictation(result,5).nextQuestion);
  assert.ok(visitForDictation(result,4,"2026-12-09").nextQuestion);
  const existing={...result,evolutionIds:[12]};
  assert.ok(visitForDictation(existing,4).nextQuestion);
  assert.ok(visitForDictation(existing,4,visit.day,13).nextQuestion);
  assert.equal(visitForDictation(existing,4,visit.day,12).clinicalDate,visit.day);
  assert.ok(visitForDictation(null,4).nextQuestion);
  const candidate={patientId:4,candidateDate:visit.day,evolutionIds:[]};
  assert.ok(visitForDictation(candidate,4,visit.day).nextQuestion);
  assert.equal(visitForDictation(candidate,4,visit.day,null,true).clinicalDate,visit.day);
  assert.ok(visitForDictation({...candidate,evolutionIds:[12]},4,visit.day,null,true).nextQuestion);
});
test("SQL real aísla espacio y ficha, no duplica el espejo de Google y recupera una cita importada",()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE appointments(owner_id,patient_id,id,day,time);
      CREATE TABLE appointment_google_events(owner_id,appointment_id,calendar_id,event_id);
      CREATE TABLE calendar_events(owner_id,patient_id,id,calendar_id,google_event_id,start_at,status,all_day,needs_patient);
      CREATE TABLE appointment_attendance(owner_id,source,ref_id,status);
      INSERT INTO appointments VALUES ('a',4,5,'2026-12-10','10:00'),('b',4,6,'2026-12-17','10:00'),('a',8,7,'2026-12-16','10:00');
      INSERT INTO appointment_google_events VALUES ('a',5,'c','g');
      INSERT INTO calendar_events VALUES ('a',4,8,'c','g','2026-12-10T13:00:00Z','confirmed',0,0),
        ('a',4,9,'c','h','2026-12-11T15:00:00Z','confirmed',0,0),('b',4,10,'c','i','2026-12-18T15:00:00Z','confirmed',0,0);
      INSERT INTO appointment_attendance VALUES ('a','app',5,'atendida'),('a','cal',9,'atendida'),('b','cal',9,'cancelada');
    `);
    const source=readFileSync(new URL("../app/agenda-box-db.ts",import.meta.url),"utf8");
    const query=source.split("function lastPatientVisit")[1].split("db.prepare(`")[1].split("`")[0];
    const rows=db.prepare(query).all("a",4,"a",4);
    assert.equal(rows.length,2);
    assert.equal(find(rows).clinicalDate,"2026-12-11");
  } finally { db.close(); }
});
