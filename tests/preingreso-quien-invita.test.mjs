// El enlace de preingreso dice quién invita: la clínica o, sin nombre de clínica, el profesional. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import nodeModule from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { INTAKE_CODE, intakeFormUrl, intakeInviteMessage, intakeInviteText, intakePreviewTags, intakePublicUrl, intakeSender, newIntakeCode, senderLabel } from '../lib/intake-invite.ts';

const src = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const ana = { firstName: 'Ana', lastName: 'Soto', title: 'Dra.' };

const clinic = (clinicName, several) => intakeSender({ ...ana, clinicName }, several);

test('nombra al doctor y a la clínica si existe, nunca a SpeakDent', () => {
  assert.equal(intakeInviteText(clinic('Clínica Sonrisa Demo')), 'Completa tus datos antes de tu atención dental con la Dra. Ana Soto en Clínica Sonrisa Demo');
  assert.equal(intakeInviteText(clinic('Sonrisa Demo')), 'Completa tus datos antes de tu atención dental con la Dra. Ana Soto en Clínica Sonrisa Demo');
  assert.equal(intakeInviteText(clinic('')), 'Completa tus datos antes de tu atención dental con la Dra. Ana Soto');
  assert.equal(intakeInviteText(intakeSender({ ...ana, title: 'Dr.' })), 'Completa tus datos antes de tu atención dental con el Dr. Ana Soto');
  assert.equal(intakeInviteText(intakeSender({ ...ana, title: undefined })), 'Completa tus datos antes de tu atención dental con Dr(a). Ana Soto');
  assert.equal(intakeInviteText(clinic('Clínica Demo', true)), 'Completa tus datos antes de tu atención dental en Clínica Demo', 'con más dentistas no promete al titular');
  assert.equal(intakeInviteText(clinic('', true)), 'Completa tus datos antes de tu atención dental con la Dra. Ana Soto');
  assert.deepEqual(clinic('Dra. Ana Soto'), { doctor: 'Dra. Ana Soto', clinic: '' }, 'no repite el nombre');
  assert.equal(clinic('Drago Dental').clinic, 'Clínica Drago Dental', '«Dr» solo como palabra completa');
  assert.equal(clinic('Centro Dental Demo').clinic, 'Centro Dental Demo');
  assert.equal(intakeInviteText(intakeSender(null)), 'Completa tus datos antes de tu atención dental');
  assert.equal(senderLabel(clinic('Clínica Demo')), 'Dra. Ana Soto · Clínica Demo');
});

test('el mensaje pone el enlace en su propia línea y funciona sin nombre', () => {
  assert.equal(intakeInviteMessage('https://x.cl/a', 'Hola'), 'Hola:\nhttps://x.cl/a');
  assert.equal(intakeInviteMessage('https://x.cl/a'), 'Completa tus datos antes de tu atención dental:\nhttps://x.cl/a');
});

test('la vista previa escapa el nombre de la clínica', () => {
  const tags = intakePreviewTags(clinic('"><script>x</script>'));
  assert.doesNotMatch(tags, /<script/);
  assert.match(tags, /&quot;&gt;&lt;script&gt;/);
});

test('enlace corto: legible, con código al azar, y lleva al formulario', () => {
  const codes = new Set(Array.from({ length: 200 }, newIntakeCode));
  assert.equal(codes.size, 200);
  for (const code of codes) assert.match(code, INTAKE_CODE);
  assert.equal(intakePublicUrl('k7m3pq9x', clinic('Clínica Ñuñoa & Cía.')), 'https://speakdent.cl/ingreso/clinica-nunoa-cia-k7m3pq9x');
  assert.equal(intakePublicUrl('k7m3pq9x', intakeSender({ ...ana, title: 'Dr(a).' })), 'https://speakdent.cl/ingreso/dr-ana-soto-k7m3pq9x');
  assert.equal(intakePublicUrl('k7m3pq9x'), 'https://speakdent.cl/ingreso/k7m3pq9x');
  const form = (path) => intakeFormUrl('https://speakdent.cl' + path);
  for (const path of ['/ingreso/clinica-demo-k7m3pq9x', '/ingreso/k7m3pq9x', '/ingreso/Clinica-Demo-K7M3PQ9X/']) assert.equal(form(path), 'https://speakdent.cl/api/ingreso-paciente?c=k7m3pq9x', path);
  assert.equal(form('/ingreso?t=abc'), 'https://speakdent.cl/api/ingreso-paciente?t=abc');
  for (const path of ['/ingresos', '/api/ingreso-paciente?c=1', '/']) assert.equal(form(path), null, path);
});

test('todos los botones de compartir usan el mismo texto', () => {
  assert.match(src('app/page.tsx'), /intakeInviteMessage\(data\.url,data\.invite\)/);
  assert.match(src('components/patient-intake-public-dialog.tsx'), /intakeInviteMessage\(link\.url, link\.invite\)/);
  assert.match(src('components/patient-intake-dialog.tsx'), /created\.invite \|\| intakeInviteText\(\)/);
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
    const response = await form.GET(new Request(intakeFormUrl(url) ?? url));
    const html = await response.text();
    return { status: response.status, title: html.match(/property="og:title" content="([^"]*)"/)?.[1], description: html.match(/property="og:description" content="([^"]*)"/)?.[1] };
  };

  const text = 'Completa tus datos antes de tu atención dental';
  const a = await post(shared, { userId: 'A', personalId: 'A' });
  assert.match(a.url, /^https:\/\/speakdent\.cl\/ingreso\/clinica-sonrisa-demo-[a-z2-9]{8}$/);
  assert.equal((await post(shared, { userId: 'A', personalId: 'A' })).url, a.url, 'el enlace es permanente');
  assert.equal(a.invite, `${text} con la Dra. Ana Soto en Clínica Sonrisa Demo`);
  assert.deepEqual(await preview(a.url), { status: 200, title: 'Dra. Ana Soto · Clínica Sonrisa Demo', description: a.invite + '.' });

  const b = await post(shared, { userId: 'B', personalId: 'B' });
  assert.equal((await preview(b.url)).description, `${text} con la Dra. Ana Soto.`);

  // Enlace largo entregado antes (QR impreso): sigue abriendo, y recibe un código corto fijo al volver a compartirlo.
  const old = 'x'.repeat(32);
  sqlite.prepare('INSERT INTO patient_intake_public_links (owner_id, public_token, created_at, updated_at) VALUES (?, ?, ?, ?)').run('C', old, '2026-12-01', '2026-12-01');
  const c = await post(shared, { userId: 'C', personalId: 'C' });
  const c2 = await post(shared, { userId: 'C', personalId: 'C' });
  assert.equal(c.url, c2.url);
  assert.deepEqual(await preview('https://speakdent.cl/api/ingreso-paciente?c=' + old), await preview(c.url));

  // El paciente envía desde el enlace corto: el preingreso llega al espacio correcto.
  const { HEALTH_QUESTIONS } = await import('../lib/health-declaration.ts');
  const code = a.url.slice(-8);
  const html = await (await form.GET(new Request(intakeFormUrl(a.url)))).text();
  assert.match(html, new RegExp(`<form id="intake" data-t="" data-c="${code}">`));
  assert.match(html, /fetch\('\/api\/ingreso-paciente'/);
  await post(form, null, { t: '', c: code, names: 'Paciente', firstSurname: 'De', secondSurname: 'Prueba Demo', birthDate: '1990-01-01', email: 'p@example.com', emailConfirm: 'p@example.com', phone: '+56 911223344',
    health: { answers: Object.fromEntries(HEALTH_QUESTIONS.map(q => [q.id, { a: 'no', d: '' }])), pregnancy: 'no', signer: 'Paciente De Prueba', accepted: true } });
  assert.equal(sqlite.prepare("SELECT owner_id FROM patient_intake_links WHERE submitted_email = 'p@example.com'").get().owner_id, 'A');

  // Clínica con más dentistas: se nombra solo la clínica.
  sqlite.exec("CREATE TABLE clinic_members (clinic_id TEXT, status TEXT, role TEXT); INSERT INTO clinic_members VALUES ('A', 'activa', 'recepcion')");
  assert.match((await preview(a.url)).title, /^Dra\. Ana Soto/, 'recepción no cuenta');
  sqlite.exec("INSERT INTO clinic_members VALUES ('A', 'activa', 'dentista')");
  assert.equal((await preview(a.url)).title, 'Clínica Sonrisa Demo');

  const invited = await post(personal, { userId: 'A', personalId: 'C' }, { email: 'paciente@example.com' });
  assert.equal(invited.emailStatus, 'sent');
  assert.match(invited.url, /^https:\/\/speakdent\.cl\/ingreso\?t=/);
  assert.equal(mails[0].from.name, 'Clínica Sonrisa Demo');
  assert.match(mails[0].text, /^Hola\. Completa tus datos antes de tu atención dental en Clínica Sonrisa Demo\. /);
  assert.equal((await preview(invited.url)).title, 'Clínica Sonrisa Demo');

  // Sin perfil, o si no se puede leer, el formulario abre igual con un texto sin nombres.
  const none = await post(shared, { userId: 'Z', personalId: 'Z' });
  assert.deepEqual(await preview(none.url), { status: 200, title: 'Datos de ingreso del paciente', description: text + '.' });
  sqlite.exec('DROP TABLE clinician_profiles');
  assert.equal((await preview(a.url)).status, 200);
  for (const bad of ['https://speakdent.cl/ingreso/clinica-sonrisa-demo-zzzzzzzz', 'https://speakdent.cl/ingreso', 'https://speakdent.cl/api/ingreso-paciente?c=no-existe'])
    assert.deepEqual(await preview(bad), { status: 404, title: undefined, description: undefined }, 'un enlace inválido no revela a nadie');
});
