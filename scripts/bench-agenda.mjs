import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {strict as assert} from 'node:assert';
const file=path=>resolve(process.argv[2]||'.',path);
const {appointmentsAsEvents,mergeAgendaEvents,uniqueAgendaEvents}=await import(pathToFileURL(file("lib/appointment-events.ts")));
const {agendaForDay}=await import(pathToFileURL(file("lib/today-agenda.ts")));
const {patients}=JSON.parse(readFileSync(file('tests/fixtures/patient-identify-corpus.json'),'utf8'));
const {agendaWeekDays}=await import(pathToFileURL(file('app/agenda-week.ts')));
// Exact date/time, title and duration of the appointment in tests/agenda-sin-duplicadas.test.mjs.
const one={id:7,patientId:1,day:"09-12-2026",time:"18:00",reason:"Cita",minutes:150};
const appointments=Array(200).fill(one);
const entries=appointmentsAsEvents(appointments,()=>patients[0].name,[]).map(e=>({...e,patientId:null}));
const tasks={
  convert:()=>appointmentsAsEvents(appointments,()=>patients[0].name,[]),
  dedup:()=>uniqueAgendaEvents(mergeAgendaEvents([],entries)),
  identify:()=>agendaForDay(entries,patients,"2026-12-09"),
  week:()=>agendaWeekDays("2026-12-07")
};
assert.equal(tasks.convert()[0].startAt,"2026-12-09T21:00:00.000Z");
assert.equal(tasks.dedup().length,1);
assert.equal(tasks.identify().filter(e=>e.patient===patients[0]).length,200);
assert.equal(tasks.week().length,7);
const out={};
for(const [name,task] of Object.entries(tasks)){
  const n=name==='week'?15:2;
  task();task();
  const times=[];
  for(let r=0;r<11;r++){
    const start=performance.now();
    for(let i=0;i<n;i++)task();
    times.push((performance.now()-start)/n);
  }
  const sorted=times.slice().sort((a,b)=>a-b);
  out[name]={median:sorted[5],min:sorted[0],max:sorted[10],times};
}
console.log(JSON.stringify(out));
