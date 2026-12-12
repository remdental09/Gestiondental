import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProtocol, instantiateProtocol, appendProtocolRows, EXAMPLE_PROTOCOLS } from "../lib/budget-protocols.ts";
import { budgetTotals } from "../lib/budget-plans.ts";
const sample={name:"Protocolo ficticio",rows:[{label:"Control",phase:"Evaluación",quantity:1.5,billingUnit:"sesión",code:"5001001"}]};
test("normalización elimina datos no reutilizables",()=>{
  const raw={...sample,patientId:33,rows:[{...sample.rows[0],teeth:[36],doneOn:"2026-12-01",area:"detalle individual",discountAmount:100,amount:10000,itemId:"old",professional:"X"}]};
  assert.deepEqual(normalizeProtocol(raw),sample);
  assert.equal(normalizeProtocol({...sample,rows:[{...sample.rows[0],quantity:0}]}),null);
  assert.equal(normalizeProtocol({...sample,rows:[{...sample.rows[0],billingUnit:"invalid"}]}),null);
});
test("aplicar usa tarifa actual, sin fecha, zona, descuento ni precio histórico",()=>{
  const rows=instantiateProtocol(sample,()=>({label:"Control actual",price:10000}));
  assert.equal(rows[0].amount,15000);
  assert.equal(rows[0].label,"Control actual");
  assert.equal(rows[0].teeth,undefined);
  assert.notEqual(rows[0].itemId,instantiateProtocol(sample,()=>null)[0].itemId);
  assert.equal(instantiateProtocol(sample,()=>null)[0].amount,0);
  assert.equal(budgetTotals(rows).total,15000);
});
test("agregar no mueve filas ni elimina registros con pagos",()=>{
  const old={label:"Prestación anterior",amount:500,itemId:"old",doneOn:"2026-12-01"};
  const added=instantiateProtocol(sample,()=>null);
  assert.equal(appendProtocolRows([old],added)[0],old);
  assert.deepEqual(appendProtocolRows([{label:"",amount:0}],added),added);
  assert.equal(appendProtocolRows(Array.from({length:100},(_,i)=>({label:"Prestación "+i,amount:1})),added),null);
});
test("ejemplos son editables y sin precios ni zonas clínicas",()=>{
  for(const protocol of EXAMPLE_PROTOCOLS) {
    assert.deepEqual(normalizeProtocol(protocol),protocol);
    assert.ok(instantiateProtocol(protocol,()=>null).every(row=>row.amount===0 && !row.teeth && !row.zone));
  }
});

import { readFileSync } from "node:fs";
test("selector conecta arancel y aplicación explícita al borrador",()=>{
  const editor=readFileSync(new URL("../components/budget-plan.tsx",import.meta.url),"utf8");
  const panel=readFileSync(new URL("../components/budget-protocols.tsx",import.meta.url),"utf8");
  assert.match(editor,/renderPrestacion=\{\(row,patch\)=><PrestacionField/);
  assert.match(editor,/Filtrar por etapa clínica/);
  assert.match(panel,/onApply\(merged\)/);
  assert.match(panel,/Agregar no guarda ni emite/);
});
