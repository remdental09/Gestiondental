import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { blocksOn, dayBlockLayout, dayRange, cardBox, freeSlots, appointmentBlockingBlock } from "../lib/agenda-box.ts";

const day = "2026-12-30";
const full = { id:1, boxId:null, professionalId:11, day, start:"00:00", end:"24:00", repeat:"none", until:null, reason:"Cierre", note:"" };
const one = [{id:11, active:true}, {id:12, active:false}];
const team = one.map(p => ({...p, active:true}));

test("Día por box sin horarios base: profesional único o seleccionado, de 00:00 a 24:00 en todas las columnas", () => {
  for (const [filter, staff] of [["",one], [11,team]]) {
    const view = dayBlockLayout(blocksOn([full],day),filter,staff);
    assert.equal(view.reserved,0);
    for (const box of [1,2,null]) {
      assert.deepEqual(view.forBox(box), [{block:full, shared:false, left:0, width:100}]);
      for (const time of ["00:00","09:00","21:00","23:50"])
        assert.equal(appointmentBlockingBlock([full], {boxId:box,professionalId:11,day,time,minutes:10}),full);
    }
    assert.deepEqual(dayRange([],day,[{start:full.start,minutes:1440}]),{from:0,to:1440});
    for (const row of [12,20]) assert.deepEqual(cardBox(full.start,1440,0,row),{top:0,height:144*row});
  }
  assert.deepEqual(dayBlockLayout([full],12,team).forBox(1),[]);
});

test("Todos conserva el cupo del colega y distingue sus bloqueos de los generales y por box", () => {
  const schedule = {boxId:1,weekdays:[3],start:"09:00",end:"10:00",blockMinutes:30};
  const slots = freeSlots(team.map(p=>({...schedule, professionalId:p.id})),1,day,[],[full]);
  assert.deepEqual(slots.map(s=>s.professionalId),[12,12]);
  const view = dayBlockLayout([full,{...full,id:2,professionalId:12}], "",team);
  const [a,b] = view.forBox(1);
  assert.ok(a.shared && b.shared && a.width>0 && a.left+a.width<=b.left && b.left+b.width===view.reserved && view.reserved<100);
  const global = {...full, professionalId:null};
  assert.equal(dayBlockLayout([global],"",team).forBox(null)[0].width,100);
  const box = dayBlockLayout([{...global,boxId:1}],"",team);
  assert.equal(box.forBox(1)[0].width,100);
  assert.deepEqual(box.forBox(2),[]);
});

test("solo el tramo de la serie vigente se marca y un día liberado queda sin rojo", () => {
  const part = {...full,start:"13:30",end:"15:00",repeat:"daily",until:"2027-01-02",excludedDays:["2026-12-31"]};
  for(const [date,count] of [[day,1],["2026-12-31",0],["2027-01-01",1],["2027-01-03",0]]) {
    const rows=dayBlockLayout(blocksOn([part],date),11,team).forBox(2);
    assert.equal(rows.length,count);
    if (count) assert.deepEqual([rows[0].block.start,rows[0].block.end],["13:30","15:00"]);
  }
  const ui=readFileSync(new URL("../components/agenda-box-day.tsx",import.meta.url),"utf8");
  assert.match(ui,/dayBlockLayout\(dayBlocks, proFilter, professionals\)/);
  assert.match(ui,/layout\.forBox\(column\.id\)/);
  assert.match(ui,/if \(blocked\) \{ setSelectedBlock\(blocked.block\); return; \}/);
});
