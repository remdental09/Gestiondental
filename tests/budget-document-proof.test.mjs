import test from "node:test";
import assert from "node:assert/strict";
import { budgetPdfDigest, readDocumentProof, readSendConfirmation, verifyBudgetDocument } from "../lib/budget-document-proof.ts";
import { buildBudgetPdf } from "../lib/budget-pdf.ts";
const issuedAt=new Date("2026-12-12T12:00:00Z");
const now=issuedAt.getTime()+1000;
test("huella exacta de PDF, prueba acotada a 24 horas",async()=>{
  const bytes=new Uint8Array([1,2,3]);
  const digest=await budgetPdfDigest(bytes);
  const proof={issuedAt:issuedAt.toISOString(),digest};
  assert.match(digest,/^[a-f0-9]{64}$/);
  assert.deepEqual(readDocumentProof(proof,now),proof);
  assert.equal(readDocumentProof(proof,now+86400000),null);
  assert.equal(readDocumentProof(proof,now-120000),null);
  assert.equal(readDocumentProof({...proof,digest:"wrong"},now),null);
  assert.equal(readSendConfirmation(proof,now),null);
  assert.ok(readSendConfirmation({...proof,to:"p@example.test",from:"c@example.test"},now));
  assert.ok(await verifyBudgetDocument(proof,bytes));
  assert.equal(await verifyBudgetDocument(proof,new Uint8Array([1,2,4])),false);
});
test("cambiar monto, modo o datos impresos invalida la huella",async()=>{
  const input={budget:{id:1,title:"Plan ficticio",date:"12 dic 2026",items:[{label:"Prestación",amount:1000}]},patientName:"Paciente ficticio",issuedAt,mode:"detailed"};
  const first=await buildBudgetPdf(input);
  const proof={issuedAt:issuedAt.toISOString(),digest:await budgetPdfDigest(first)};
  assert.ok(await verifyBudgetDocument(proof,await buildBudgetPdf(input)));
  for(const modified of [{...input,mode:"total"},{...input,patientName:"Otro nombre"},{...input,budget:{...input.budget,items:[{label:"Prestación",amount:2000}]}}]) assert.equal(await verifyBudgetDocument(proof,await buildBudgetPdf(modified)),false);
});
