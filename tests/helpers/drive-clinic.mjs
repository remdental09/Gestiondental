import { readFileSync, readdirSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

// drive-oauth y drive-backup reales, D1 sobre SQLite en memoria y un Google simulado. Todas las fichas son sintéticas.
const require = createRequire(import.meta.url);
const orm = require('drizzle-orm');
const { drizzle } = require('drizzle-orm/d1');
const LIBS = ['attachment-name', 'drive-backup-tables', 'drive-backup-rotation', 'backup-markdown', 'implants', 'biomedical-products', 'budget-plans', 'anamnesis', 'patient-address', 'cron-budget', 'consent-signature', 'priority', 'calendar-two-way', 'calendar-import', 'agenda-box', 'professionals', 'appointment-booking', 'appointment-events', 'next-control', 'dashboard', 'google-live-cache'];
const modules = Object.fromEntries(await Promise.all(LIBS.map(async name => ['@/lib/' + name, await import(`../../lib/${name}.ts`)])));
modules['@/db/schema'] = await import('../../db/schema.ts');
const compile = name => ts.transpileModule(readFileSync(new URL(`../../app/${name}.ts`, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const migrations = readdirSync(new URL('../../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()
  .flatMap(file => readFileSync(new URL('../../drizzle/' + file, import.meta.url), 'utf8').split('--> statement-breakpoint'));
const SECRET = 'secreto-de-prueba';

export async function clinic(patients = 1) {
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
    // `google.delay(url, method)` simula cuánto tarda Google en responder (milisegundos).
    if (google.delay) await new Promise(resolve => setTimeout(resolve, google.delay(url, method)));
    if (url.hostname === 'oauth2.googleapis.com') { google.tokenCalls++; return google.revoked ? reply({ error: 'invalid_grant' }, 400) : reply({ access_token: 'token' }); }
    if (url.hostname === 'docs.googleapis.com') {
      const file = google.files.get(url.pathname.split('/')[3].replace(':batchUpdate', ''));
      // Como Google: insertText quita caracteres de control y de uso privado.
      if (method === 'POST') { file.text = JSON.parse(init.body).requests.at(-1).insertText.text.replace(/[\u0000-\u0008\u000C-\u001F-]/g, ''); return reply({}); }
      const content = (file.text || '') + '\n';
      return reply({ body: { content: [{ endIndex: content.length + 1, paragraph: { elements: [{ textRun: { content } }] } }] } });
    }
    // Calendar: se anota lo que la app le pide a Google; `google.calendarDown` simula que falla.
    if (url.pathname.startsWith('/calendar/v3/')) { (google.calendar ??= []).push({ method, path: decodeURIComponent(url.pathname), body: init.body ? JSON.parse(init.body) : null }); return google.calendarDown ? reply({ error: { status: 'UNAVAILABLE' } }, 503) : reply({ id: last }); }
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
    // Importaciones relativas entre archivos de app/ (p. ej. «./calendar-ics.ts»).
    if (name.startsWith('./')) name = '@/app/' + name.slice(2).replace(/\.ts$/, '');
    if (name === 'cloudflare:workers') return { env };
    if (name === 'drizzle-orm') return orm;
    if (name === 'ical.js') return require('ical.js');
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
  return { ...oauth, ...backup, load, sqlite, d1, google, user, addMirror, attach, evolve, count, files, status: () => oauth.googleDriveStatus(user) };
}

