import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
test('documentos recientes: solo emitidos del espacio autorizado, unión segura y orden de emisión', () => {
  const route=read('app/api/documentos/route.ts');
  const recent=route.slice(route.indexOf('if (params.get("recientes")'),route.indexOf('const patientId = Number(params'));
  assert.match(recent,/isStaffRole\(spaceRoleOf\(user\)\)/);
  assert.match(recent,/eq\(patients.ownerId, patientDocuments.ownerId\)/);
    assert.match(recent,/orderBy\(desc\(patientDocuments.issuedAt\), desc\(patientDocuments.id\)\).limit\(limit\).offset\(start\)/);
  // Presupuestos: solo del espacio, unidos a su paciente del mismo espacio.
  assert.match(recent,/eq\(patients.ownerId, budgets.ownerId\)/);
  assert.match(recent,/where\(eq\(budgets.ownerId, user.userId\)\)/);
  assert.match(recent,/where\(and\(eq\(budgets.ownerId, user.userId\), gte\(budgets.createdAt, since\)\)\)/);
  assert.doesNotMatch(recent,/budgets\.items/);
  // El conteo por tipo usa el mismo filtro de espacio y estado que la lista.
  assert.match(recent,/where\(and\(issued, gte\(patientDocuments.issuedAt, since\)\)\)/);
  assert.match(recent,/const issued = and\(eq\(patientDocuments.ownerId, user.userId\), eq\(patientDocuments.status, "emitido"\)\)/);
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

test('documentos recientes: filtros, páginas, conteo y días en hora de Chile', async () => {
  const lib = await import('../lib/recent-documents.ts');
  assert.deepEqual(lib.kindsForFilter('receta'), ['receta', 'receta_magistral']);
  assert.deepEqual(lib.kindsForFilter('todos'), []);
  assert.equal(lib.isRecentDocumentFilter('borrador'), false);
  assert.equal(lib.parseRecentOffset(null), 0);
  assert.equal(lib.parseRecentOffset('20'), 20);
  assert.equal(lib.parseRecentOffset('-1'), null);
  assert.equal(lib.parseRecentOffset('1.5'), null);
  assert.equal(lib.parseRecentOffset('999999'), null);
  const counts = lib.summarizeKindCounts([{ kind: 'receta', total: 3 }, { kind: 'receta_magistral', total: 1 }, { kind: 'certificado', total: 1 }, { kind: 'orden', total: 2 }]);
  assert.deepEqual(counts, { todos: 7, receta: 4, certificado: 1, orden: 2, consentimiento: 0, presupuesto: 0 });
  assert.equal(lib.recentSummaryText(counts, 30), 'Últimos 30 días: 4 recetas · 1 certificado · 2 órdenes');
  assert.equal(lib.recentSummaryText(lib.summarizeKindCounts([]), 30), 'Últimos 30 días: ningún documento emitido');
  // 12-dic-2026 21:00 UTC = 18:00 en Santiago (verano, UTC−3).
  const now = new Date('2026-12-12T21:00:00Z');
  assert.equal(lib.recentDayLabel('2026-12-12T12:00:00Z', now), 'Hoy');
  // 02:30 UTC del 12 = 23:30 del 11 en Santiago → «Ayer».
  assert.equal(lib.recentDayLabel('2026-12-12T02:30:00Z', now), 'Ayer');
  assert.match(lib.recentDayLabel('2026-12-08T15:00:00Z', now), /^Martes, 8 de diciembre$/);
  assert.match(lib.recentDayLabel('2025-12-08T15:00:00Z', now), /2025/);
  assert.equal(lib.recentTime('2026-12-12T12:05:00Z'), '09:05');
  const groups = lib.groupRecentByDay([{ issuedAt: '2026-12-12T20:00:00Z' }, { issuedAt: '2026-12-12T13:00:00Z' }, { issuedAt: '2026-12-11T13:00:00Z' }], now);
  assert.deepEqual(groups.map(g => [g.label, g.items.length]), [['Hoy', 2], ['Ayer', 1]]);
});
test('documentos recientes: el panel filtra por tipo y pide más páginas sin repetir', () => {
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /recientes=1&tipo=\$\{recentFilter\}/);
  assert.match(panel, /&desde=\$\{recentDocuments.length\}/);
  assert.match(panel, /!previous.some\(item => recentEntryKey\(item\) === recentEntryKey\(doc\)\)/);
  // Una página que llega después de cambiar el filtro se descarta.
  assert.match(panel, /if \(generation !== recentGenerationRef.current\) return;/);
  assert.match(panel, /chooseRecentFilter = \(filter: RecentDocumentFilter\) => \{ if \(filter === recentFilter\) return; resetRecent\(\);/);
  const route = read('app/api/documentos/route.ts');
  assert.match(route, /hasMore = rows.length > RECENT_PAGE_SIZE && offset \+ RECENT_PAGE_SIZE <= RECENT_MAX_OFFSET/);
  assert.match(panel, /aria-pressed=\{recentFilter === item.value\}/);
  assert.doesNotMatch(panel.slice(panel.indexOf('aria-label="Últimos documentos emitidos"'), panel.indexOf('aria-label="Vista previa del documento"')), /overflow-x-(auto|scroll)/);
});

test('documentos recientes: los presupuestos entran en «Todos», tienen filtro propio y se abren en su ficha', async () => {
  const lib = await import('../lib/recent-documents.ts');
  assert.equal(lib.isRecentDocumentFilter('presupuesto'), true);
  assert.equal(lib.filterIncludesBudgets('todos'), true);
  assert.equal(lib.filterIncludesBudgets('receta'), false);
  assert.equal(lib.filterIncludesDocuments('presupuesto'), false);
  const counts = lib.summarizeKindCounts([{ kind: 'receta', total: 19 }, { kind: 'certificado', total: 2 }, { kind: 'consentimiento', total: 8 }, { kind: 'presupuesto', total: 5 }]);
  assert.equal(counts.presupuesto, 5);
  assert.equal(lib.recentSummaryText(counts, 30), 'Últimos 30 días: 19 recetas · 2 certificados · 8 consentimientos · 5 presupuestos');
  // Mezcla por fecha; el mismo número de folio en las dos tablas no se confunde.
  const d = (id, at) => ({ source: 'documento', id, issuedAt: at });
  const b = (id, at) => ({ source: 'presupuesto', id, issuedAt: at });
  const docs = [d(9, '2026-12-17T10:00:00Z'), d(7, '2026-12-15T10:00:00Z'), d(5, '2026-12-10T10:00:00Z')];
  const budgets = [b(9, '2026-12-16T10:00:00Z'), b(4, '2026-12-12T10:00:00Z')];
  const all = lib.mergeRecentPage(docs, budgets, 0, 10).map(lib.recentEntryKey);
  assert.deepEqual(all, ['documento:9', 'presupuesto:9', 'documento:7', 'presupuesto:4', 'documento:5']);
  assert.deepEqual(lib.mergeRecentPage(docs, budgets, 2, 2).map(lib.recentEntryKey), ['documento:7', 'presupuesto:4']);
  assert.deepEqual(lib.mergeRecentPage(docs, budgets, 4, 2).map(lib.recentEntryKey), ['documento:5']);
  const panel = read('components/documentation-panel.tsx');
  assert.match(panel, /if \(doc.source === "presupuesto"\) \{ onOpenBudgets\(doc.patientId\); return; \}/);
  assert.match(panel, /key=\{recentEntryKey\(doc\)\}/);
});
test('menú: «Documentación» se muestra como «Últimos documentos emitidos» sin cambiar su id', async () => {
  const map = await import('../lib/speakdent-map.ts');
  assert.equal(map.sectionLabel('Documentación'), 'Últimos documentos emitidos');
  assert.equal(map.resolveSection('últimos documentos emitidos'), 'Documentación');
  assert.equal(map.resolveSection('documentación'), 'Documentación');
  const page = read('app/page.tsx');
  assert.match(page, /\{sectionLabel\(name\)\}/);
  assert.match(page, /\{sectionLabel\(section\)\}<\/h1>/);
});
