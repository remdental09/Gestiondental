import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

// La copia completa de punta a punta: drive-oauth y drive-backup reales, D1 sobre SQLite en memoria y un Google simulado.
// Todas las fichas son sintéticas.
const require = createRequire(import.meta.url);
const orm = require('drizzle-orm');
const { drizzle } = require('drizzle-orm/d1');
const LIBS = ['attachment-name', 'drive-backup-rotation', 'backup-markdown', 'implants', 'biomedical-products', 'budget-plans', 'anamnesis', 'patient-address', 'cron-budget', 'consent-signature'];
const modules = Object.fromEntries(await Promise.all(LIBS.map(async name => ['@/lib/' + name, await import(`../lib/${name}.ts`)])));
modules['@/db/schema'] = await import('../db/schema.ts');
const compile = name => ts.transpileModule(readFileSync(new URL(`../app/${name}.ts`, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const migrations = readdirSync(new URL('../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()
  .flatMap(file => readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8').split('--> statement-breakpoint'));
const SECRET = 'secreto-de-prueba';

async function clinic(patients = 1) {
  const sqlite = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  for (const statement of migrations) try { sqlite.exec(statement); } catch (error) { if (!/already exists|duplicate column/.test(error.message)) throw error; }
  const d1 = { queries: 0, broken: null, pause: null };
  const hit = async sql => { d1.queries++; if (d1.broken?.test(sql)) throw new Error('D1_ERROR: fallo sintético'); await d1.pause?.(sql); };
  const execute = (sql, values, mode) => {
    const statement = sqlite.prepare(sql), bound = values.map(value => value === undefined ? null : typeof value === 'boolean' ? Number(value) : value);
    if (mode === 'raw') { statement.setReturnArrays(true); return statement.all(...bound); }
    if (mode === 'first') return statement.get(...bound) ?? null;
    if (mode === 'run') return { success: true, meta: statement.run(...bound), results: [] };
    return { success: true, results: statement.all(...bound), meta: {} };
  };
  const prepared = (sql, values) => ({
    sql, values,
    bind: (...next) => prepared(sql, next),
    ...Object.fromEntries(['first', 'all', 'run', 'raw'].map(mode => [mode, async () => { await hit(sql); return execute(sql, values, mode); }])),
  });
  const DB = { prepare: sql => prepared(sql, []), batch: async list => { await hit('BATCH ' + list.map(item => item.sql).join(' ')); return list.map(item => execute(item.sql, item.values, 'all')); } };

  const google = { files: new Map(), next: 0, revoked: false, tokenCalls: 0 };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetch = async (address, init = {}) => {
    const url = new URL(address), method = init.method || 'GET', last = url.pathname.split('/').pop();
    if (url.hostname === 'oauth2.googleapis.com') { google.tokenCalls++; return google.revoked ? reply({ error: 'invalid_grant' }, 400) : reply({ access_token: 'token' }); }
    if (url.hostname === 'docs.googleapis.com') {
      const file = google.files.get(url.pathname.split('/')[3].replace(':batchUpdate', ''));
      // Como Google: insertText quita caracteres de control y de uso privado.
      if (method === 'POST') { file.text = JSON.parse(init.body).requests.at(-1).insertText.text.replace(/[\u0000-\u0008\u000C-\u001F-]/g, ''); return reply({}); }
      const content = (file.text || '') + '\n';
      return reply({ body: { content: [{ endIndex: content.length + 1, paragraph: { elements: [{ textRun: { content } }] } }] } });
    }
    const save = (data) => { const id = 'archivo' + (++google.next); google.files.set(id, { id, ...data }); return reply({ id, ...data }); };
    if (url.pathname.startsWith('/upload/session/')) return save({ ...JSON.parse(decodeURIComponent(url.pathname.slice('/upload/session/'.length))), size: String(init.body.byteLength), attachment: true });
    if (url.pathname.startsWith('/upload/')) {
      if (url.searchParams.get('uploadType') === 'resumable') return new Response('', { headers: { Location: 'https://www.googleapis.com/upload/session/' + encodeURIComponent(init.body) } });
      return method === 'PATCH' ? reply({ id: last }, google.files.has(last) ? 200 : 404) : save({});
    }
    if (url.pathname === '/drive/v3/files' && method === 'POST') return save(JSON.parse(init.body));
    return google.files.has(last) ? reply(google.files.get(last)) : reply({ error: { status: 'NOT_FOUND' } }, 404);
  };

  const env = { DB, BUCKET: { get: async () => ({ arrayBuffer: async () => new Uint8Array(10).buffer }) }, GOOGLE_DRIVE_CLIENT_ID: 'id', GOOGLE_DRIVE_CLIENT_SECRET: SECRET };
  const loaded = new Map();
  const load = name => {
    if (name === 'cloudflare:workers') return { env };
    if (name === 'drizzle-orm') return orm;
    if (name === '@/db') return { getDb: () => drizzle(DB, { schema: modules['@/db/schema'] }) };
    if (name === '@/app/appointment-mail-db') return {};
    if (modules[name]) return modules[name];
    if (!loaded.has(name)) {
      const exports = {};
      loaded.set(name, exports);
      runInThisContext(`(function (exports, require, fetch) {${compile(name.slice('@/app/'.length))}\n})`)(exports, load, fetch);
    }
    return loaded.get(name);
  };
  const oauth = load('@/app/drive-oauth'), backup = load('@/app/drive-backup');

  const user = { userId: 'owner', email: 'prueba@example.test' };
  for (let id = 1; id <= patients; id++) sqlite.prepare("INSERT INTO patients (id, owner_id, name, birth_date, reason, status, allergies, history, phone, email, created_at, updated_at) VALUES (?, 'owner', ?, '1980-01-01', '', 'x', '', '', '', '', '2026-01-01', '2026-01-01')").run(id, 'Ficha Sintética ' + id);
  const refresh = async () => {
    const encode = text => new TextEncoder().encode(text);
    const source = await crypto.subtle.importKey('raw', encode(SECRET), 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: encode('gestion-dental-google-drive-v1'), info: encode('owner') }, source, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    return Buffer.concat([nonce, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, encode('autorizacion')))]).toString('base64url');
  };
  await oauth.googleDriveStatus(user);
  sqlite.prepare("INSERT INTO google_drive_connections VALUES ('owner', 'principal-sub', ?, ?, NULL, '2026-01-01', '2026-01-01')").run(user.email, await refresh());
  const addMirror = async () => sqlite.prepare("INSERT INTO google_drive_mirrors VALUES ('owner', 'copia-sub', 'copia@example.test', ?, NULL, '2026-01-01', '2026-01-01')").run(await refresh());
  const attach = (patient, count) => { for (let i = 0; i < count; i++) sqlite.prepare("INSERT INTO clinical_images (owner_id, patient_id, object_key, name, kind, note, size, content_type, added_at) VALUES ('owner', ?, 'k', 'imagen', 'x', '', 10, 'image/png', '2026-01-01')").run(patient); };
  const evolve = (body) => sqlite.prepare("INSERT INTO evolutions (owner_id, patient_id, clinical_date, recorded_at, title, body, backup_status) VALUES ('owner', 1, '2026-01-01', '2026-01-01', 'Control', ?, 'not_configured')").run(body);
  const count = table => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const files = kind => [...google.files.values()].filter(file => kind === 'attachment' ? file.attachment : file.mimeType?.endsWith(kind)).length;
  return { ...oauth, ...backup, sqlite, d1, google, user, addMirror, attach, evolve, count, files, status: () => oauth.googleDriveStatus(user) };
}

for (const account of ['principal', 'adicional']) {
  test(`primera copia con más de 3 adjuntos (cuenta ${account}): avanza en la misma carpeta y termina`, async () => {
    const app = await clinic();
    if (account === 'adicional') { await app.runScheduledDriveBackup(); await app.addMirror(); }
    app.attach(1, 5);
    const table = account === 'principal' ? 'drive_backups' : 'drive_mirror_backups';
    const done = () => app.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE snapshot_digest != ''`).get().n;
    for (let pass = 0; pass < 6; pass++) await app.runScheduledDriveBackup();
    assert.equal(done(), 1);
    const accounts = account === 'principal' ? 1 : 2;
    assert.equal(app.files('folder'), accounts * 2, 'una carpeta general y una del paciente por cuenta');
    assert.equal(app.files('document'), accounts);
    assert.equal(app.files('attachment'), 5 * accounts, 'ningún adjunto se sube dos veces');
    assert.equal((await app.status()).failures.length, 0);
    assert.equal(app.count('drive_backup_drafts'), 0);
  });
}

test('mientras faltan adjuntos la ficha queda avisada', async () => {
  const app = await clinic();
  app.attach(1, 5);
  await app.syncGoogleDrive(app.user, { patientId: 1 });
  assert.deepEqual((await app.status()).failures.map(item => item.patientId), [1]);
});

test('autorización rechazada: un aviso por la cuenta, no uno por ficha, y se borra al volver a entrar', async () => {
  const app = await clinic(10);
  app.google.revoked = true;
  await app.runScheduledDriveBackup();
  let status = await app.status();
  assert.deepEqual(status.accountProblems.map(item => item.email), ['prueba@example.test']);
  assert.equal(status.failures.length, 0);
  app.google.tokenCalls = 0;
  await app.syncGoogleDrive(app.user, { afterPatientId: 0 });
  assert.equal(app.google.tokenCalls, 1, 'no insiste ficha por ficha');
  app.google.revoked = false;
  await app.runScheduledDriveBackup();
  status = await app.status();
  assert.equal(status.accountProblems.length, 0);
  assert.equal(app.count('drive_backups'), 10);
});

test('si la ficha cambia mientras se copia, queda pendiente y sin aviso falso', async () => {
  const app = await clinic();
  app.evolve('uno');
  await app.syncGoogleDrive(app.user, { patientId: 1 });
  app.evolve('dos');
  let release, entered, held = false;
  const gate = new Promise(resolve => { release = resolve; }), inside = new Promise(resolve => { entered = resolve; });
  app.d1.pause = async sql => { if (!held && /INSERT INTO drive_md_files/.test(sql)) { held = true; entered(); await gate; } };
  const older = app.syncGoogleDrive(app.user, { patientId: 1 });
  await inside;
  app.evolve('tres');
  assert.equal((await app.syncGoogleDrive(app.user, { patientId: 1 })).results[0].saved, true);
  release();
  assert.equal((await older).results[0].saved, false);
  assert.equal((await app.getDriveSnapshot('owner', 1)).pending, true, 'la copia anterior pudo escribir encima: se vuelve a copiar');
  assert.equal((await app.status()).failures.length, 0);
});

test('una anamnesis o un odontograma dañados no se dan por respaldados ni se copian al registro', async () => {
  const app = await clinic(2);
  await app.runScheduledDriveBackup();
  app.sqlite.exec("CREATE TABLE IF NOT EXISTS patient_anamnesis (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, patient_id))");
  app.sqlite.exec("INSERT INTO patient_anamnesis VALUES ('owner', 1, '{\"nota\":\"TEXTO-SINTETICO\"', 'x')");
  app.sqlite.exec("INSERT INTO tooth_statuses (owner_id, patient_id, data, updated_at) VALUES ('owner', 2, '{\"teeth\": TEXTO-SINTETICO}', 'x')");
  const run = await app.runScheduledDriveBackup();
  const status = await app.status();
  assert.equal(status.failures.length, 2);
  assert.ok(status.failures.every(item => /formato dañado/.test(item.reason)));
  assert.doesNotMatch(JSON.stringify([run, status]), /TEXTO-SINTETICO/);
});

test('el texto con caracteres que Google quita igual se verifica', async () => {
  const app = await clinic();
  app.evolve(' control\r\nsin novedad');
  const response = await app.syncGoogleDrive(app.user, { patientId: 1 });
  assert.equal(response.results[0].saved, true);
});

for (const [name, broken] of [['la lectura conjunta falla pero cada tabla responde', /^BATCH/], ['ninguna ficha se puede leer', /^BATCH|FROM patient_anamnesis/]]) {
  test(`tope de D1 respetado cuando ${name}`, async () => {
    const app = await clinic(150);
    app.d1.broken = broken;
    for (let pass = 0; pass < 3; pass++) {
      app.d1.queries = 0;
      await app.runScheduledDriveBackup();
      assert.ok(app.d1.queries < 1000, `pasada ${pass}: ${app.d1.queries} consultas`);
    }
    assert.equal(app.count('backup_heartbeat'), 1);
    // El cursor avanza: tres pasadas llegan más allá de la primera tanda.
    if (broken.source.includes('anamnesis')) assert.ok(app.count('drive_backup_failures') > 60);
  });
}
