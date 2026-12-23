import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { apiDenied } from '../lib/role-policy.ts';

// Casos inventados: ningún dato de pacientes.
const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);

test('subir desde el equipo: queda en la bandeja propia, solo PDF, JPG o PNG, y no cruza orígenes', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  const stub = (code) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true });
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return stub('export const env = globalThis.__gdTestEnv;');
      if (specifier === '@/app/chatgpt-auth') return stub('export const getChatGPTUser = async () => globalThis.__gdUser;');
      if (specifier.startsWith('@/')) return next(pathToFileURL(path.join(root, specifier.slice(2))).href + '.ts', context);
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE clinical_images (owner_id TEXT, size INTEGER); CREATE TABLE cadcam_files (owner_id TEXT, size INTEGER, storage TEXT);
    CREATE TABLE report_inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, message_id TEXT NOT NULL, from_email TEXT NOT NULL, subject TEXT NOT NULL, object_key TEXT NOT NULL, name TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL, received_at TEXT NOT NULL, mail_body TEXT NOT NULL DEFAULT '', mail_date TEXT NOT NULL DEFAULT '', read_status TEXT NOT NULL DEFAULT 'pendiente', doc_kind TEXT NOT NULL DEFAULT '')`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = sqlite.prepare(sql).run(...values); return { meta: { last_row_id: Number(r.lastInsertRowid) } }; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  const stored = new Map();
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql) }, BUCKET: { put: async (key, bytes) => stored.set(key, bytes), delete: async (key) => stored.delete(key) } };
  globalThis.__gdUser = { userId: 'clinica', personalId: 'yo' };
  const { POST } = await import('../app/api/inbox/route.ts');
  const send = async (content, kind, origin = 'https://app.test') => {
    const data = new FormData();
    data.set('file', new Blob([content]), 'x'); data.set('name', 'examen.pdf'); data.set('kind', kind);
    const response = await POST(new Request('https://app.test/api/inbox', { method: 'POST', body: data, headers: { origin } }));
    return [response.status, await response.json()];
  };

  const [status, body] = await send('%PDF-1.4 prueba', 'pase');
  assert.deepEqual([status, body], [201, { id: 1 }]);
  const row = sqlite.prepare('SELECT * FROM report_inbox').get();
  assert.deepEqual([row.owner_id, row.subject, row.name, row.content_type, row.doc_kind, row.read_status, row.from_email], ['yo', 'Subido desde tu equipo', 'examen.pdf', 'application/pdf', 'pase', 'pendiente', '']);
  assert.ok(stored.has(row.object_key) && row.object_key.startsWith('inbox/yo/'));

  assert.equal((await send('no es un pdf', 'pase'))[0], 400);
  assert.equal((await send('%PDF-1.4 prueba', 'receta'))[0], 400);
  assert.equal((await send('%PDF-1.4 prueba', '', 'https://otro.test'))[0], 403);
  assert.equal((await send(new Uint8Array(10 * 1024 * 1024 + 1), ''))[0], 413);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM report_inbox').get().n, 1);
  for (let i = 0; i < 29; i++) await send('%PDF-1.4 prueba', '');
  assert.equal((await send('%PDF-1.4 prueba', ''))[0], 409);
  assert.equal(stored.size, 30);
  globalThis.__gdUser = null;
  assert.equal((await send('%PDF-1.4 prueba', ''))[0], 401);
});

test('la pantalla ofrece subir, explica cómo y avisa que lo lee OpenAI; el equipo de apoyo no puede', () => {
  const upload = src('components/inbox-upload.tsx');
  for (const label of ['Subir o pegar', 'Pegar examen', 'Subir examen', 'Subir pase', 'Subir archivo', 'WhatsApp', 'OpenAI']) assert.ok(upload.includes(label), label);
  assert.match(src('components/received-imaging.tsx'), /<InboxUpload medical=\{medical\}/);
  assert.match(src('lib/public-pages.ts'), /los subes en «Imagenología recibida» o «Exámenes, pases y dispositivos médicos»/);
  assert.ok(apiDenied('recepcion', 'POST', '/api/inbox'));
  assert.ok(apiDenied('asistente', 'POST', '/api/inbox'));
});
