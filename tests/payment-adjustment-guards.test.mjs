import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ITEM_ALLOCATION_GUARD, SCHEDULE_ALLOCATION_GUARD } from "../lib/payment-adjustment-guards.ts";

test("las asignaciones cambiadas abortan antes de ajustar un pago",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE payment_allocations(id INTEGER, owner_id TEXT, payment_id INTEGER, item_index INTEGER, item_label TEXT, amount INTEGER); INSERT INTO payment_allocations VALUES(1,'owner',7,0,'Prueba',100)");
  const snapshot=[{id:1,item_index:0,item_label:"Prueba",amount:100}];
  const check=()=>db.prepare(ITEM_ALLOCATION_GUARD).get("owner",7,1,JSON.stringify(snapshot),"owner",7);
  assert.doesNotThrow(check);
  db.exec("UPDATE payment_allocations SET amount=101 WHERE id=1");
  assert.throws(check,/integer overflow/);
  db.close();
});

test("las cuotas detectan cambios aunque el total siga igual",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE payment_schedule_allocations(id TEXT, owner_id TEXT, payment_id INTEGER, schedule_id TEXT, installment_id TEXT, amount INTEGER); INSERT INTO payment_schedule_allocations VALUES('a','owner',7,'s','i',100)");
  const snapshot=[{id:"a",paymentId:7,scheduleId:"s",installmentId:"i",amount:100}];
  const check=()=>db.prepare(SCHEDULE_ALLOCATION_GUARD("schedule")).get("owner","s",1,JSON.stringify(snapshot),"owner","s");
  assert.doesNotThrow(check);
  db.exec("UPDATE payment_schedule_allocations SET installment_id='otra'");
  assert.throws(check,/integer overflow/);
  db.close();
});
