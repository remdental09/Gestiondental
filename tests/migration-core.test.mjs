import test from "node:test";
import assert from "node:assert/strict";
import { prepareMigration, recordKey, MAX_RECORDS } from "../lib/migration/core.mjs";

const source = {system:"fixture",dataset:"synthetic-clinic"};
const row = (kind,id,extra={}) => ({kind,id,provenance:{file:"fixture.csv",row:1},data:{},...extra});
const envelope = records => ({version:1,source,records});
const patient = id => row("patient",id);
const budget = (id,patientId) => row("budget",id,{patientId});
const payment = (id,patientId,budgetId) => row("payment",id,{patientId,budgetId,data:{amountMinor:5000,currency:"CLP"}});

test("dependency order is independent of input order", () => {
  const plan=prepareMigration(envelope([payment("pay","p","b"),budget("b","p"),patient("p")]));
  assert.equal(plan.validEnvelope,true);
  assert.equal(plan.blocked,0);
  assert.deepEqual(plan.ordered.map(r=>r.kind),["patient","budget","payment"]);
  assert.equal(plan.counts.payment.reviewable,1);
});
test("duplicate source IDs block all occurrences and dependent rows", () => {
  const plan=prepareMigration(envelope([patient("p"),patient("p"),budget("b","p"),payment("pay","p","b")]));
  assert.equal(plan.reviewable,0);
  assert.equal(plan.blocked,4);
  assert.equal(plan.issues.filter(i=>i.code==="DUPLICATE_SOURCE_ID").length,2);
});
test("malformed duplicate cannot hide an identity conflict", () => {
  const plan=prepareMigration(envelope([patient("p"),row("patient","p",{data:null}),row("evolution","e",{patientId:"p"})]));
  assert.equal(plan.blocked,3);
});
test("a payment must not attach to another patient's budget", () => {
  const plan=prepareMigration(envelope([patient("a"),patient("b"),budget("x","b"),payment("y","a","x")]));
  assert.equal(plan.blocked,1);
  assert.deepEqual(plan.issues,[{index:3,code:"BUDGET_PATIENT_MISMATCH"}]);
});
test("unknown parent is blocked; same names never resolve identity", () => {
  const plan=prepareMigration(envelope([row("patient","p",{data:{name:"SYNTHETIC"}}),row("evolution","e",{patientId:"SYNTHETIC"})]));
  assert.equal(plan.reviewable,1);
  assert.equal(plan.issues[0].code,"UNRESOLVED_PATIENT");
});
test("source keys preserve leading zeros, case, separators and namespace", () => {
  assert.notEqual(recordKey(source,"patient","01"),recordKey(source,"patient","1"));
  assert.notEqual(recordKey(source,"patient","A"),recordKey(source,"patient","a"));
  assert.notEqual(recordKey(source,"patient","A"),recordKey(source,"budget","A"));
  assert.notEqual(recordKey({system:"a:b",dataset:"c"},"patient","x"),recordKey({system:"a",dataset:"b:c"},"patient","x"));
  assert.notEqual(recordKey(source,"patient","A"),recordKey({...source,dataset:"other"},"patient","A"));
});
test("invalid records and envelope are rejected without silent coercion", () => {
  const plan=prepareMigration(envelope([patient(1),patient(" p"),row("unknown","q"),row("patient","p",{data:{n:NaN}}),row("payment","y",{patientId:"p",data:{amountMinor:1.5,currency:"CLP"}})]));
  assert.equal(plan.reviewable,0);
  assert.equal(plan.blocked,5);
  assert.equal(prepareMigration({...envelope([]),version:2}).validEnvelope,false);
  assert.equal(prepareMigration(envelope(new Array(MAX_RECORDS+1))).validEnvelope,false);
});
test("malformed JSON payloads are rejected, reports do not echo clinical text", () => {
  const cycle={};cycle.self=cycle;
  const plan=prepareMigration(envelope([row("patient","p",{data:cycle}),row("patient","q",{data:JSON.parse('{"__proto__":{"polluted":true}}')}),row("patient","r",{data:{notes:"SECRET_FIXTURE",oversize:"x".repeat(270000)}})]));
  assert.equal(plan.blocked,3);
  assert.equal(JSON.stringify(plan).includes("SECRET_FIXTURE"),false);
});
test("same input is deterministic and untouched; 12000 synthetic records reconcile", () => {
  const records=[];
  for(let i=0;i<4000;i++){const id=String(i);records.push(patient(id),budget("b"+id,id),payment("pay"+id,id,"b"+id));}
  const input=envelope(records);
  const before=JSON.stringify(input);
  const plan=prepareMigration(input);
  assert.equal(plan.total,12000);
  assert.equal(plan.reviewable,12000);
  assert.equal(plan.blocked,0);
  assert.equal(plan.counts.patient.reviewable,4000);
  assert.equal(plan.counts.budget.reviewable,4000);
  assert.equal(plan.counts.payment.reviewable,4000);
  assert.deepEqual(plan,prepareMigration(input));
  assert.equal(JSON.stringify(input),before);
});
