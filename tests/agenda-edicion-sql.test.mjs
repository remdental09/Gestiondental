import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import * as agenda from "../lib/agenda-box.ts";

test("edición atómica en SQLite mantiene el ID y protege contra versiones obsoletas y duplicados",async()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE agenda_blocks(id INTEGER PRIMARY KEY, owner_id TEXT,box_id INTEGER,professional_id INTEGER,
    day TEXT,start_time TEXT,end_time TEXT,reason TEXT,note TEXT,repeat TEXT,until TEXT,removed_at TEXT,excluded_days TEXT);
    INSERT INTO agenda_blocks VALUES(1,'A',NULL,5,'2099-07-07','10:00','12:00','Original','','none',NULL,NULL,''),
    (2,'A',NULL,5,'2099-07-07','11:00','12:00','Cambio','','none',NULL,NULL,'');`);
  const api={}, modules={
    "@/lib/agenda-box":agenda,"@/lib/calendar-two-way":{chileDayTime:()=>({day:"2099-07-01"})},
    "@/app/professionals-db":{database:async()=>({prepare:sql=>({bind:(...params)=>({first:async()=>db.prepare(sql).get(...params)})})})}
  };
  const source=readFileSync(new URL("../app/agenda-box-db.ts",import.meta.url),"utf8");
  runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports:api,require:name=>modules[name]??{}});
  const before=await api.getActiveBlock("A",1);
  const change={start:"09:00",end:"12:00",reason:"Cambio",note:""};
  assert.equal((await api.editBlock("B",before,change)).ok,false);
  assert.equal((await api.editBlock("A",before,{...change,start:"11:00"})).ok,false);
  assert.equal((await api.editBlock("A",before,{...change,end:"08:00"})).ok,false);
  const saved=await api.editBlock("A",before,change);
  assert.equal(saved.ok,true);assert.equal(saved.block.id,1);assert.equal(saved.block.professionalId,5);
  assert.equal((await api.editBlock("A",before,{...change,start:"08:00"})).ok,false);
  assert.equal((await api.getActiveBlock("A",1)).start,"09:00");
  db.close();
});
