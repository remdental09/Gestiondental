import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
test('documentos recientes: solo emitidos del espacio autorizado, unión segura y orden de emisión', () => {
  const route=read('app/api/documentos/route.ts');
  const recent=route.slice(route.indexOf('if (params.get("recientes")'),route.indexOf('const patientId = Number(params'));
  assert.match(recent,/isStaffRole\(spaceRoleOf\(user\)\)/);
  assert.match(recent,/eq\(patients.ownerId, patientDocuments.ownerId\)/);
  assert.match(recent,/eq\(patientDocuments.ownerId, user.userId\)/);
  assert.match(recent,/eq\(patientDocuments.status, "emitido"\)/);
  assert.match(recent,/orderBy\(desc\(patientDocuments.issuedAt\), desc\(patientDocuments.id\)\).limit\(10\)/);
  assert.doesNotMatch(recent,/patientDocuments\.(content|verifyToken|contentHash)/);
  assert.match(recent,/private, no-store/);
});
test('documentos recientes: abre el paciente y el ID exacto, nunca otro documento', () => {
  const panel=read('components/documentation-panel.tsx');
  assert.match(panel,/!embedded && !patient && <section className="surface" aria-label="Últimos documentos emitidos"/);
  assert.match(panel,/recentTargetRef.current = \{ patientId: doc.patientId, id: doc.id \}/);
  assert.match(panel,/setPatientId\(doc.patientId\)/);
  assert.match(panel,/item.id === target.id && item.patientId === patientId && item.status === "emitido"/);
  assert.match(panel,/setActiveDocumentId\(selected.id\)/);
  assert.match(panel,/patientId=\$\{patientId\}&id=\$\{target.id\}/);
  assert.match(panel,/documentFolio\(doc.id\)/);
});
