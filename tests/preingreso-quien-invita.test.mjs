// El enlace de preingreso dice quién invita: la clínica o, sin nombre de clínica, el profesional. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import nodeModule from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { intakeInviteMessage, intakePreviewTags, intakeSender } from '../lib/intake-invite.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const ana = { firstName: 'Ana', lastName: 'Soto', title: 'Dra.' };

test('nombra a la clínica y, si no tiene nombre, al profesional', () => {
  assert.equal(intakeSender({ ...ana, clinicName: 'Sonrisa Demo' }), 'clínica Sonrisa Demo');
  for (const name of ['Clínica Demo', 'CLINICA DEMO', 'Centro Dental Demo', 'Dra. Ana Soto']) assert.equal(intakeSender({ ...ana, clinicName: name }), name, 'no repite «clínica»');
  assert.equal(intakeSender({ ...ana, clinicName: 'Drago Dental' }), 'clínica Drago Dental', '«Dr» solo como palabra completa');
  assert.equal(intakeSender({ ...ana, clinicName: '  ' }), 'Dra. Ana Soto');
  assert.equal(intakeSender({ ...ana, title: 'Dr.' }), 'Dr. Ana Soto');
  assert.equal(intakeSender(null), '');
});

test('el mensaje conserva el enlace y funciona sin perfil', () => {
  assert.equal(intakeInviteMessage('https://x.cl/?c=1', 'clínica Demo'), 'Completa tus datos antes de tu atención dental en SpeakDent, clínica Demo: https://x.cl/?c=1');
  assert.equal(intakeInviteMessage('https://x.cl/?c=1', ''), 'Completa tus datos antes de tu atención dental en SpeakDent: https://x.cl/?c=1');
});

test('la vista previa escapa el nombre de la clínica', () => {
  const tags = intakePreviewTags('clínica "><script>x</script>');
  assert.doesNotMatch(tags, /<script/);
  assert.match(tags, /&quot;&gt;&lt;script&gt;/);
});

test('todos los botones de compartir usan el mismo texto', () => {
  assert.match(src('app/page.tsx'), /intakeInviteMessage\(data\.url,data\.sender\)/);
  assert.match(src('components/patient-intake-public-dialog.tsx'), /intakeInviteMessage\(link\.url, link\.sender\)/);
  assert.match(src('components/patient-intake-dialog.tsx'), /intakeInviteText\(created\.sender\)/);
});

const canRun = typeof nodeModule.registerHooks === 'function' && await import('node:sqlite').then(() => true, () => false);
test('con base real: el enlace compartido y su vista previa muestran la cuenta que lo generó', { skip: !canRun && 'node:sqlite o registerHooks no disponibles' }, async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = path.resolve(new URL('..', import.meta.url).pathname);
  const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') return stub('export const env = globalThis.__gdTestEnv;');
      if (specifier === '@/app/chatgpt-auth') return stub('export const getChatGPTUser = async () => globalThis.__gdTestUser;');
      if (specifier === '@/app/intake-receipt-mail') return stub('export const queueIntakeReceipt = async () => false;');
      if (specifier.startsWith('@/')) { const base = path.join(root, specifier.slice(2)); return next(pathToFileURL([base + '.ts', base + '.tsx'].find(existsSync) ?? path.join(base, 'index.ts')).href, context); }
      if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.startsWith('file:') && !context.parentURL.includes('node_modules')) {
        const base = path.join(path.dirname(new URL(context.parentURL).pathname), specifier);
        const file = [base + '.ts', base + '.tsx', path.join(base, 'index.ts')].find(existsSync);
        if (file) return next(pathToFileURL(file).href, context);
      }
      return next(specifier, context);
    },
  });
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => { const r = sqlite.prepare(sql).run(...values); return { success: true, meta: { changes: Number(r.changes) } }; },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    raw: async () => sqlite.prepare(sql).all(...values).map(Object.values),
  });
  const mails = [];
  globalThis.__gdTestEnv = { DB: { prepare: (sql) => statement(sql), batch: (list) => Promise.all(list.map(s => s.run())) }, EMAIL: { send: async (mail) => { mails.push(mail); } } };
  const schema = await import('../db/schema.ts');
  const { getTableConfig } = await import('drizzle-orm/sqlite-core');
  for (const table of [schema.patientIntakeLinks, schema.patientIntakePublicLinks]) {
    const { name, columns } = getTableConfig(table);
    sqlite.exec(`CREATE TABLE ${name} (${columns.map(c => `${c.name} ${c.getSQLType()}${c.primary ? ' PRIMARY KEY' : ''}`).join(', ')})`);
  }
  const { saveProfile } = await import('../app/clinician-profile-db.ts');
  const base = { ...ana, rut: '1-9', specialty: 'Endodoncia' };
  await saveProfile('A', 'a@example.com', { ...base, clinicName: 'Sonrisa Demo' });
  await saveProfile('B', 'b@example.com', base);
  // Profesional invitado: comparte desde el espacio A, aunque su consulta propia tenga otro nombre.
  await saveProfile('C', 'c@example.com', { ...base, clinicName: 'Otra Consulta' });

  const form = await import('../app/api/ingreso-paciente/route.ts');
  const shared = await import('../app/api/ingreso-paciente/publico/route.ts');
  const personal = await import('../app/api/ingreso-paciente/enlace/route.ts');
  const post = async (route, user, body = {}) => {
    globalThis.__gdTestUser = user;
    const response = await route.POST(new Request('https://speakdent.cl/api/x', { method: 'POST', headers: { origin: 'https://speakdent.cl', 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    assert.ok(response.ok, `estado ${response.status}`);
    return response.json();
  };
  const preview = async (url) => {
    const response = await form.GET(new Request(url));
    const html = await response.text();
    return { status: response.status, title: html.match(/property="og:title" content="([^"]*)"/)?.[1], description: html.match(/property="og:description" content="([^"]*)"/)?.[1] };
  };

  const a = await post(shared, { userId: 'A', personalId: 'A' });
  assert.equal(a.sender, 'clínica Sonrisa Demo');
  assert.deepEqual(await preview(a.url), { status: 200, title: 'Datos de ingreso del paciente · clínica Sonrisa Demo', description: 'Completa tus datos antes de tu atención dental en SpeakDent, clínica Sonrisa Demo.' });

  const b = await post(shared, { userId: 'B', personalId: 'B' });
  assert.equal((await preview(b.url)).description, 'Completa tus datos antes de tu atención dental en SpeakDent, Dra. Ana Soto.');

  const invited = await post(personal, { userId: 'A', personalId: 'C' }, { email: 'paciente@example.com' });
  assert.equal(invited.emailStatus, 'sent');
  assert.match(mails[0].text, /^Hola\. Clínica Sonrisa Demo te invita/);
  assert.match((await preview(invited.url)).title, /clínica Sonrisa Demo$/);

  // Sin perfil, o si el perfil no se puede leer, el formulario abre igual con el texto de siempre.
  const none = await post(shared, { userId: 'Z', personalId: 'Z' });
  assert.deepEqual(await preview(none.url), { status: 200, title: 'Datos de ingreso del paciente', description: 'Completa tus datos antes de tu atención dental en SpeakDent.' });
  sqlite.exec('DROP TABLE clinician_profiles');
  assert.equal((await preview(a.url)).status, 200);
  const invalid = await preview('https://speakdent.cl/api/ingreso-paciente?c=no-existe');
  assert.deepEqual(invalid, { status: 404, title: undefined, description: undefined }, 'un enlace inválido no revela a nadie');
});
