import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import * as implantsLib from '../lib/implants.ts';
import * as rotation from '../lib/drive-backup-rotation.ts';
import * as attachmentLib from '../lib/attachment-name.ts';

// Casos sintéticos: una copia nunca se da por buena si está incompleta, y una ficha que falla no detiene a las demás.
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const TABLES = ['patients', 'evolutions', 'budgets', 'appointments', 'periodontalExams', 'toothStatuses', 'clinicalImages', 'patientDocuments', 'consentSignatures', 'driveBackups', 'biomedicalProducts', 'implants'];
const tables = Object.fromEntries(TABLES.map(name => [name, { name, ...Object.fromEntries(['id', 'ownerId', 'patientId', 'status'].map(key => [key, key])) }]));

// Lo que sale de la vm vive en otro contexto: se normaliza antes de comparar.
const plain = value => JSON.parse(JSON.stringify(value));

/** `errors`: tabla o lector → (idPaciente) => Error | undefined. */
function snapshots({ errors = {}, bodies = {} } = {}) {
  const patient = id => ({ id, ownerId: 'owner', name: 'Paciente Ejemplo ' + id, birthDate: '1980-01-01', rut: null, phone: '', email: '', reason: '', status: 'Evaluación', allergies: '', history: '', driveFolderId: null, createdAt: '2026-10-01T12:00:00Z' });
  const rows = Object.fromEntries(TABLES.map(name => [name, []]));
  rows.patients = [patient(1), patient(2), patient(3)];
  rows.evolutions = Object.entries(bodies).map(([id, body]) => ({ id: Number(id), ownerId: 'owner', patientId: Number(id), clinicalDate: '2026-10-01', recordedAt: '2026-10-01T12:00:00Z', title: 'Control', body }));
  const fail = (key, id) => { const error = errors[key]?.(id); if (error) throw error; };
  const getDb = () => ({
    select: () => ({
      from(table) {
        const query = {
          conditions: [], max: Infinity,
          where(conditions) { this.conditions = [conditions].flat(Infinity); return this; },
          orderBy() { return this; },
          result() {
            const wanted = this.conditions.find(item => item.column === (table.name === 'patients' ? 'id' : 'patientId') && !item.greater)?.value;
            fail(table.name, wanted);
            return rows[table.name].filter(row => this.conditions.every(({ column, value, greater }) => column === 'status' || (greater ? row[column] > value : row[column] === value))).slice(0, this.max);
          },
          limit(n) { this.max = n; return this; },
          then(resolve, reject) { return Promise.resolve().then(() => this.result()).then(resolve, reject); },
        };
        return query;
      },
    }),
  });
  const exports = {};
  runInNewContext(compile('../app/drive-backup.ts'), {
    exports,
    require: name => ({
      'drizzle-orm': { and: (...c) => c, asc: value => value, eq: (column, value) => ({ column, value }), gt: (column, value) => ({ column, value, greater: true }) },
      '@/db': { getDb },
      '@/db/schema': tables,
      '@/lib/implants': implantsLib,
      '@/lib/backup-markdown': { fichaMarkdown: () => '# Ficha\n' },
      '@/lib/attachment-name': attachmentLib,
      '@/app/anamnesis-db': { loadAnamnesis: async (_owner, id) => { fail('anamnesis', id); return null; } },
      '@/app/patient-address-db': { loadAddresses: async (_owner, strict) => { if (strict) fail('address'); return new Map(); } },
      '@/app/document-issuance-db': { ensureDocumentIssuanceColumns: async () => undefined },
      '@/app/consent-signature-db': { ensureConsentSignatureTable: async () => undefined },
      '@/app/drive-backup-extras': { loadRecordExtras: async (_owner, id) => { fail('extras', id); return []; } },
    })[name],
    crypto, TextEncoder, Date, Uint8Array, ArrayBuffer,
  });
  return exports;
}

for (const table of ['patientDocuments', 'consentSignatures', 'biomedicalProducts']) {
  test(`si falla la lectura de ${table} la copia no se arma incompleta`, async () => {
    const { getDriveSnapshot } = snapshots({ errors: { [table]: () => new Error('D1_ERROR: fallo transitorio') } });
    await assert.rejects(() => getDriveSnapshot('owner', 1), /transitorio/);
  });
  test(`si la tabla ${table} todavía no existe, no hay nada que copiar y el respaldo sigue`, async () => {
    const missing = new Error('Failed query', { cause: new Error('D1_ERROR: no such table: x: SQLITE_ERROR') });
    const { getDriveSnapshot } = snapshots({ errors: { [table]: () => missing } });
    assert.equal((await getDriveSnapshot('owner', 1)).patientId, 1);
  });
}

for (const reader of ['anamnesis', 'address', 'extras']) {
  test(`si falla la lectura de ${reader} la copia no se da por buena`, async () => {
    const { getDriveSnapshot } = snapshots({ errors: { [reader]: () => new Error('sin lectura') } });
    await assert.rejects(() => getDriveSnapshot('owner', 1), /sin lectura/);
  });
}

test('una ficha grande se copia; sobre el tope de Google Docs falla con un motivo claro', async () => {
  const { getDriveSnapshot, backupReason, MAX_BACKUP_CHARS } = snapshots({ bodies: { 1: 'x'.repeat(300_000), 2: 'x'.repeat(1_100_000) } });
  assert.ok((await getDriveSnapshot('owner', 1)).documentText.length > 300_000);
  assert.ok(MAX_BACKUP_CHARS <= 1_020_000);
  const error = await getDriveSnapshot('owner', 2).then(() => null, reason => reason);
  assert.match(backupReason(error), /tamaño máximo/);
  assert.doesNotMatch(backupReason(new Error('Failed query: select * from x')), /select/);
});

test('en la cola, la ficha que falla queda anotada y las siguientes se revisan igual', async () => {
  const { listDriveBackupQueue } = snapshots({ errors: { evolutions: id => id === 1 ? new Error('Failed query: evoluciones') : undefined } });
  const queue = await listDriveBackupQueue('owner', 0, 2);
  assert.deepEqual(plain(queue.pending.map(item => item.patientId)), [2]);
  assert.deepEqual(plain(queue.failed.map(item => item.patientId)), [1]);
  assert.equal(queue.nextAfterPatientId, 2);
});

/** drive-oauth real sobre SQLite en memoria; las fichas se simulan en `ficha(id)`. */
function drive(ficha) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE patients (id INTEGER PRIMARY KEY, owner_id TEXT, name TEXT)');
  for (const id of [1, 2, 3]) sqlite.prepare('INSERT INTO patients VALUES (?, ?, ?)').run(id, 'owner', 'Paciente Ejemplo ' + id);
  const DB = { prepare(sql) {
    const statement = values => ({
      bind: (...next) => statement(next),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => sqlite.prepare(sql).run(...values),
    });
    return statement([]);
  } };
  class BackupReason extends Error {}
  const getDriveSnapshot = async (_owner, id) => ficha(id);
  const exports = {};
  runInNewContext(compile('../app/drive-oauth.ts'), {
    exports,
    require: name => ({
      'cloudflare:workers': { env: { DB, GOOGLE_DRIVE_CLIENT_ID: 'id', GOOGLE_DRIVE_CLIENT_SECRET: 'secreto-de-prueba' } },
      '@/lib/attachment-name': attachmentLib,
      '@/lib/drive-backup-rotation': rotation,
      '@/app/drive-backup': {
        BackupReason, getDriveSnapshot, confirmDriveSnapshot: async () => ({ saved: false }),
        backupReason: () => 'No se pudo copiar.', technicalDetail: error => error.message,
        listDriveBackupQueue: async (_owner, after, limit) => {
          const ids = [1, 2, 3].filter(id => id > after), selected = ids.slice(0, limit);
          const pending = [], upToDate = [], failed = [];
          for (const id of selected) try { await getDriveSnapshot('owner', id); upToDate.push(id); } catch { failed.push({ patientId: id, message: 'No se pudo copiar.', detail: 'fallo' }); }
          return { pending, upToDate, failed, scanned: selected.length, nextAfterPatientId: ids.length > limit ? selected.at(-1) : null };
        },
      },
      '@/app/appointment-mail-db': {},
    })[name] ?? {},
    crypto, TextEncoder, TextDecoder, Date, Uint8Array, ArrayBuffer, URL, URLSearchParams, Response, console,
    fetch: async () => { throw new Error('sin red en las pruebas'); },
  });
  const user = { userId: 'owner', email: 'prueba@example.test' };
  const connect = async () => {
    await exports.googleDriveStatus(user);
    sqlite.prepare('INSERT INTO google_drive_connections VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'sub', 'prueba@example.test', 'x', '2026-10-01', '2026-10-01');
  };
  return { ...exports, sqlite, user, connect };
}
const ok = id => ({ patientId: id, name: 'Paciente Ejemplo ' + id, digest: 'igual', pending: false });

test('el respaldo automático avisa qué ficha quedó sin copia y borra el aviso cuando se arregla', async () => {
  let broken = true;
  const app = drive(id => { if (id === 1 && broken) throw new Error('ficha rota'); return ok(id); });
  await app.connect();
  const run = await app.runScheduledDriveBackup();
  assert.deepEqual(plain(run.results.map(item => [item.patientId, item.saved])), [[1, false]]);
  let status = await app.googleDriveStatus(app.user);
  assert.deepEqual(plain(status.failures.map(item => [item.patientId, item.name])), [[1, 'Paciente Ejemplo 1']]);
  broken = false;
  await app.runScheduledDriveBackup();
  status = await app.googleDriveStatus(app.user);
  assert.equal(status.failures.length, 0);
});

test('al guardar una ficha que no se puede armar, queda el aviso sin tratarlo como falla de la cuenta', async () => {
  const app = drive(() => { throw new Error('ficha rota'); });
  await app.connect();
  const response = await app.syncGoogleDrive(app.user, { patientId: 2 });
  assert.equal(response.results[0].saved, false);
  assert.deepEqual(plain((await app.googleDriveStatus(app.user)).failures.map(item => item.patientId)), [2]);
});

test('en la cuenta adicional una ficha que falla no traba a las siguientes', async () => {
  let broken = true;
  const app = drive(id => { if (id === 1 && broken) throw new Error('ficha rota'); return ok(id); });
  await app.connect();
  await app.syncDriveMirrors(app.user, 'cron', 6);
  app.sqlite.prepare('INSERT INTO google_drive_mirrors VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'copia', 'copia@example.test', 'x', '2026-10-01', '2026-10-01');
  for (const id of [2, 3]) app.sqlite.prepare('INSERT INTO drive_mirror_backups VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'copia', id, 'doc', 'igual', '2026-10-01');
  const { results } = await app.syncDriveMirrors(app.user, 'cron', 6);
  assert.deepEqual(plain(results.map(item => [item.patientId, item.saved])), [[1, false]]);
  const cursor = app.sqlite.prepare("SELECT after_patient_id AS after FROM drive_backup_cursor WHERE account = 'copia:copia'").get();
  assert.equal(cursor.after, 0); // recorrió las 3 y vuelve a empezar
  assert.deepEqual(plain((await app.googleDriveStatus(app.user)).failures.map(item => item.patientId)), [1]);
  broken = false;
  app.sqlite.prepare('INSERT INTO drive_mirror_backups VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'copia', 1, 'doc', 'igual', '2026-10-01');
  await app.syncDriveMirrors(app.user, 'cron', 6);
  assert.equal((await app.googleDriveStatus(app.user)).failures.length, 0);
});

test('cuenta adicional: un tropiezo pasajero se reintenta y un fallo repetido deja anotada la causa', async () => {
  let calls = 0, always = false;
  const app = drive(id => { if (id === 1 && (always || calls++ === 0)) throw new Error('D1 ocupada'); return ok(id); });
  await app.connect();
  await app.syncDriveMirrors(app.user, 'cron', 6);
  app.sqlite.prepare('INSERT INTO google_drive_mirrors VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'copia', 'copia@example.test', 'x', '2026-10-01', '2026-10-01');
  for (const id of [1, 2, 3]) app.sqlite.prepare('INSERT INTO drive_mirror_backups VALUES (?, ?, ?, ?, NULL, ?, ?)').run('owner', 'copia', id, 'doc', 'igual', '2026-10-01');
  assert.deepEqual(plain((await app.syncDriveMirrors(app.user, 'cron', 6)).results), []);
  always = true;
  await app.syncDriveMirrors(app.user, 'cron', 6);
  assert.match(app.sqlite.prepare('SELECT detail FROM backup_runs ORDER BY id DESC LIMIT 1').get().detail, /Causa: D1 ocupada/);
});
