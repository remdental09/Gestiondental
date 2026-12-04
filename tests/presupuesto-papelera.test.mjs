import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import * as plans from '../lib/budget-plans.ts';
import * as trash from '../lib/budget-trash.ts';
import { clinicalActionDenied } from '../lib/role-policy.ts';

// app/budget-trash real sobre SQLite en memoria con las migraciones reales. Datos sintéticos.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const compiled = ts.transpileModule(read('app/budget-trash.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const store = {};
new Function('exports', 'require', compiled)(store, name => ({ '@/lib/budget-plans': plans, '@/lib/budget-trash': trash })[name]);

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(f => f.endsWith('.sql')).sort())
    for (const statement of read('drizzle/' + file).split('--> statement-breakpoint')) try { sqlite.exec(statement); } catch (error) { if (!/already exists|duplicate column/.test(error.message)) throw error; }
  sqlite.exec('CREATE TABLE IF NOT EXISTS budget_authors (owner_id TEXT, budget_id INTEGER, author_id TEXT, author_name TEXT, author_email TEXT)');
  const prepare = (sql, values = []) => ({
    bind: (...next) => prepare(sql, next),
    run: async () => sqlite.prepare(sql).run(...values),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  const db = { prepare: sql => prepare(sql), batch: async list => { sqlite.exec('BEGIN'); try { for (const item of list) await item.run(); sqlite.exec('COMMIT'); } catch (error) { sqlite.exec('ROLLBACK'); throw error; } } };
  const add = (id, parentBudgetId = null, owner = 'owner') => sqlite.prepare("INSERT INTO budgets (id, owner_id, patient_id, title, items, status, created_at) VALUES (?, ?, 1, ?, ?, 'Borrador', '2026-01-01')")
    .run(id, owner, `Plan ${id}`, plans.encodeBudgetData([{ label: 'Prestación sintética', amount: 1000 }], { isAlternative: parentBudgetId !== null, parentBudgetId }));
  const ids = table => sqlite.prepare(`SELECT ${table === 'budgets' ? 'id' : 'budget_id'} AS id FROM ${table} ORDER BY 1`).all().map(row => row.id);
  return { db, sqlite, add, ids };
}

test('eliminar un plan lleva sus alternativas a la papelera y restaurar devuelve los mismos números', async () => {
  const { db, add, ids } = database();
  add(1); add(2, 1); add(3);
  const group = await store.budgetGroup(db, 'owner', 1, 1);
  assert.deepEqual(group, [1, 2]);
  await store.trashBudgets(db, 'owner', 1, group, 'prueba@example.test');
  assert.deepEqual(ids('budgets'), [3]);
  assert.deepEqual(ids('budget_trash'), [1, 2]);
  assert.deepEqual(await store.restoreBudgets(db, 'owner', 1, 2), { ids: [1, 2] });
  assert.deepEqual(ids('budgets'), [1, 2, 3]);
  assert.deepEqual(ids('budget_trash'), []);
});

test('otro espacio no ve, elimina ni restaura', async () => {
  const { db, add, ids } = database();
  add(1);
  assert.deepEqual(await store.budgetGroup(db, 'ajeno', 1, 1), []);
  await store.trashBudgets(db, 'owner', 1, [1], 'x');
  assert.deepEqual(await store.listBudgetTrash(db, 'ajeno', 1), []);
  assert.ok('reason' in await store.restoreBudgets(db, 'ajeno', 1, 1));
  assert.deepEqual(ids('budgets'), []);
});

test('una alternativa sola no vuelve sin su principal', async () => {
  const { db, add } = database();
  add(1); add(2, 1);
  await store.trashBudgets(db, 'owner', 1, [2], 'x');
  await store.trashBudgets(db, 'owner', 1, [1], 'x');
  assert.match((await store.restoreBudgets(db, 'owner', 1, 2)).reason, /principal/);
  await store.restoreBudgets(db, 'owner', 1, 1);
  assert.deepEqual(await store.restoreBudgets(db, 'owner', 1, 2), { ids: [2] });
});

test('restaurar una alternativa respeta los abonos del principal y el grupo completo se conoce antes', async () => {
  const { db, sqlite, add } = database();
  add(1); add(2, 1);
  await store.trashBudgets(db, 'owner', 1, [2], 'x');
  assert.deepEqual(await store.trashGroup(db, 'owner', 1, 2), [2]);
  const columns = sqlite.prepare('PRAGMA table_info(payments)').all().filter(c => c.notnull && c.dflt_value === null && !c.pk).map(c => c.name).filter(n => !['owner_id', 'budget_id'].includes(n));
  sqlite.prepare(`INSERT INTO payments (owner_id, budget_id, ${columns.join(', ')}) VALUES ('owner', 1, ${columns.map(() => 1).join(', ')})`).run();
  assert.match((await store.restoreBudgets(db, 'owner', 1, 2)).reason, /abonos/);
});

test('a los 30 días se borra definitivamente, no antes', async () => {
  const { db, add, ids } = database();
  add(1); add(2);
  const now = new Date('2026-06-30T12:00:00Z');
  await store.trashBudgets(db, 'owner', 1, [1], 'x', new Date('2026-05-31T12:00:00Z'));
  await store.trashBudgets(db, 'owner', 1, [2], 'x', new Date('2026-06-01T12:00:00Z'));
  await store.purgeBudgetTrash(db, 'owner', now);
  assert.deepEqual(ids('budget_trash'), [2]);
  assert.equal(trash.trashDaysLeft('2026-06-01T12:00:00.000Z', now), 1);
});

test('con abonos no se elimina, y la advertencia dice qué pasa', async () => {
  const { db, sqlite, add } = database();
  add(1);
  assert.equal(await store.hasPayments(db, 'owner', [1]), false);
  const columns = sqlite.prepare('PRAGMA table_info(payments)').all().filter(c => c.notnull && c.dflt_value === null && !c.pk).map(c => c.name).filter(n => !['owner_id', 'budget_id'].includes(n));
  sqlite.prepare(`INSERT INTO payments (owner_id, budget_id, ${columns.join(', ')}) VALUES ('owner', 1, ${columns.map(() => 1).join(', ')})`).run();
  assert.equal(await store.hasPayments(db, 'owner', [1]), true);
  const warning = trash.deleteBudgetWarning({ title: 'Plan', items: [{ label: 'a', amount: 1000, doneOn: '2026-01-01' }] }, 2);
  assert.match(warning, /2 alternativas/); assert.match(warning, /30 días/); assert.match(warning, /1 realizada/);
});

test('ruta: eliminar exige permiso y sin abonos; recepción y asistente no eliminan', () => {
  const route = read('app/api/clinical/route.ts');
  const block = route.slice(route.indexOf('action === "deleteBudget"'), route.indexOf('action === "listBudgetTrash"'));
  assert.match(block, /budgetAccess\(ownerId, id\)/);
  assert.match(block, /hasPayments/);
  for (const role of ['recepcion', 'asistente']) for (const action of ['deleteBudget', 'restoreBudget']) assert.ok(clinicalActionDenied(role, action));
  assert.match(route.slice(route.indexOf('action === "restoreBudget"')), /for \(const id of await trashGroup\(/);
  assert.match(route, /plan con alternativas/);
  // Quitar la última prestación tampoco borra de inmediato.
  assert.doesNotMatch(route, /db\.delete\(budgets\)/);
});
