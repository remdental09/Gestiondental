import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { clinic } from './helpers/drive-clinic.mjs';
import { CORE_TABLES, EXTRA_SOURCES, NOT_IN_PATIENT_COPY } from '../lib/drive-backup-tables.ts';

// La copia en Drive lleva la ficha completa. Todos los datos de estas pruebas son sintéticos.
const root = new URL('../', import.meta.url);
const walk = dir => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(`${dir}${entry.name}/`) : [`${dir}${entry.name}`]);
// Se unen las cadenas partidas con «+» para ver cada sentencia completa.
const sources = ['app/', 'lib/', 'db/', 'drizzle/', 'scripts/'].flatMap(walk).filter(file => /\.(ts|tsx|sql|mjs)$/.test(file) && file !== 'lib/drive-backup-tables.ts')
  .map(file => ({ file, text: readFileSync(new URL(file, root), 'utf8').replace(/"\s*\+\s*\n?\s*"/g, '') }));

const declaredTables = () => new Set(sources.flatMap(({ text }) => [
  ...[...text.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+[`"]?([a-z_0-9]+)[`"]?\s*\(/g)].map(match => match[1]),
  ...[...text.matchAll(/sqliteTable\("([a-z_0-9]+)"/g)].map(match => match[1]),
// Las migraciones que rehacen una tabla usan nombres temporales «__new_…».
]).filter(name => !name.startsWith('__new_')));

/** Las tablas y columnas que la aplicación crea mientras funciona. */
const runtimeStatements = () => sources.filter(({ file }) => /^(app|lib)\//.test(file))
  .flatMap(({ text }) => [...text.matchAll(/"((?:CREATE TABLE IF NOT EXISTS|ALTER TABLE) [^"]+)"/g)].map(match => match[1]));

async function fullClinic(patients = 1) {
  const app = await clinic(patients);
  for (let round = 0; round < 2; round++) for (const statement of runtimeStatements()) try { app.sqlite.exec(statement); } catch (error) { if (!/already exists|duplicate column|no such table/.test(error.message)) throw error; }
  const columns = table => app.sqlite.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
  const insert = (table, values) => {
    const names = Object.keys(values);
    app.sqlite.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(values));
  };
  return { ...app, columns, insert };
}

const PNG = 'data:image/png;base64,' + Buffer.from('imagen-sintetica-de-firma').toString('base64');

test('toda tabla de la base está decidida: se copia a Drive o se anota por qué no', () => {
  const declared = declaredTables();
  const copied = new Set([...CORE_TABLES, ...EXTRA_SOURCES.map(source => source.table)]);
  assert.deepEqual([...declared].filter(table => !copied.has(table) && !NOT_IN_PATIENT_COPY[table]).sort(), [], 'agregar la tabla nueva a lib/drive-backup-tables.ts');
  assert.deepEqual([...copied, ...Object.keys(NOT_IN_PATIENT_COPY)].filter(table => !declared.has(table)), [], 'nombres que ya no existen');
  assert.deepEqual(Object.keys(NOT_IN_PATIENT_COPY).filter(table => copied.has(table)), []);
});

/**
 * Columnas que no van en el documento: punteros de la propia copia o de la sincronización, identificadores
 * internos de usuarios, llaves de enlaces y marcas que cambian solas.
 */
const NOT_WRITTEN = {
  patients: ['drive_folder_id', 'updated_at'], evolutions: ['source_document_id', 'backup_status', 'request_id'], budgets: ['creation_request_id'],
  tooth_statuses: ['updated_at'], clinical_images: ['object_key'], patient_documents: ['created_by', 'verify_token'],
  // La imagen de la firma se copia como archivo (se comprueba aparte).
  consent_signatures: ['image', 'token_hash', 'token_expires_at', 'created_at', 'status', 'id', 'document_id'],
  // ai_read es sí/no.
  biomedical_products: ['created_by', 'ai_read'], patient_addresses: ['updated_at'], patient_anamnesis: ['updated_at'],
  // Solo columnas simples: el formato de sus listas se prueba en las pruebas de implantes.
  // treatment_plan se transforma a objeto validado por backupImplant antes de llegar al documento.
  implants: ['created_by', 'history', 'images', 'stage_notes', 'connection', 'treatment_plan'],
  // El plan se resume con sus cuotas legibles; la fecha de creación y la primera fecha duplicada no se imprimen.
  payment_schedules: ['created_at', 'first_due_on'],
  payment_schedule_installments: ['created_at'],
  payment_schedule_allocations: ['created_at'],
};

test('cada columna de cada parte de la ficha llega a la copia, y nada de otra ficha ni de otro espacio', async () => {
  const app = await fullClinic(1);
  app.sqlite.exec('DELETE FROM patients');
  const fill = (patientId, owner, mark) => {
    const base = patientId * 100;
    const ids = { patients: patientId, evolutions: base + 1, budgets: base + 2, appointments: base + 3, payments: base + 4, patient_documents: base + 5, calendar_events: base + 6, payment_schedules: `schedule-${base}`, payment_schedule_installments: `installment-${base}`, payment_schedule_allocations: `schedule-allocation-${base}` };
    const marked = (table, fixed = {}) => {
      const values = {};
      for (const column of app.columns(table)) values[column] = `${mark}-${table}-${column}`;
      if ('owner_id' in values) values.owner_id = owner;
      if ('patient_id' in values) values.patient_id = patientId;
      if (ids[table] && 'id' in values) values.id = ids[table];
      else if ('id' in values) values.id = base + 50;
      for (const [column, value] of Object.entries(fixed)) if (column in values) values[column] = value;
      app.insert(table, values);
    };
    const json = (table, extra = {}) => JSON.stringify({ marca: `${mark}-${table}-data`, ...extra });
    marked('patients');
    marked('evolutions', { status: 'anulada', evolution_id: null });
    marked('budgets', { items: JSON.stringify([{ label: `${mark}-budgets-items`, amount: 1000 }]) });
    marked('appointments');
    marked('periodontal_exams', { teeth: json('periodontal_exams').replace('-data', '-teeth') });
    marked('tooth_statuses', { data: json('tooth_statuses') });
    marked('clinical_images');
    marked('patient_documents', { content: `${mark}-patient_documents-content` });
    marked('consent_signatures', { document_id: ids.patient_documents, status: 'firmado', image: PNG });
    marked('biomedical_products', { details: JSON.stringify([{ label: 'Dato', value: `${mark}-biomedical_products-details` }]) });
    marked('implants', { history: '[]', images: '[]', stage_notes: '', connection: '' });
    marked('patient_addresses');
    marked('patient_anamnesis', { data: JSON.stringify({ observations: `${mark}-patient_anamnesis-data` }) });
    for (const source of EXTRA_SOURCES) {
      if (source.table === 'appointments') continue;
      const fixed = { evolution_id: ids.evolutions, budget_id: ids.budgets, payment_id: ids.payments, ref_id: ids.appointments, schedule_id: ids.payment_schedules, installment_id: ids.payment_schedule_installments, source: 'app' };
      if (source.table === 'payment_schedules') Object.assign(fixed, { total_amount: 1000, installment_count: 2, frequency: 'monthly', status: 'active' });
      if (source.table === 'payment_schedule_installments') Object.assign(fixed, { number: 1, amount: 1000, due_on: '2026-12-06' });
      if (source.table === 'payment_schedule_allocations') Object.assign(fixed, { amount: 1000 });
      for (const column of source.json ?? []) fixed[column] = json(source.table).replace('-data', '-' + column);
      marked(source.table, fixed);
    }
  };
  fill(1, 'owner', 'PROPIA');
  fill(2, 'owner', 'OTRAFICHA');
  fill(3, 'otro-espacio', 'AJENA');

  const snapshot = await app.getDriveSnapshot('owner', 1);
  const text = snapshot.documentText;
  const checked = new Set([...CORE_TABLES, ...EXTRA_SOURCES.map(source => source.table)]);
  const missing = [];
  for (const table of checked) {
    const omit = new Set(['id', 'owner_id', 'patient_id', ...(NOT_WRITTEN[table] ?? []), ...EXTRA_SOURCES.filter(source => source.table === table && !CORE_TABLES.includes(table)).flatMap(source => source.omit ?? [])]);
    // Referencias entre tablas: llevan el número real, no la marca.
    for (const reference of ['evolution_id', 'budget_id', 'payment_id', 'ref_id', 'source', 'document_id', 'schedule_id', 'installment_id']) omit.add(reference);
    if (table === 'evolutions') omit.delete('status');
    for (const column of app.columns(table)) {
      if (omit.has(column)) continue;
      const readableValues = {
        payment_schedules: { total_amount: "$1.000", installment_count: "2", frequency: "Mensual", status: "Activo" },
        payment_schedule_installments: { number: "Cuota 1", amount: "$1.000", due_on: "06-12-2026" },
        payment_schedule_allocations: { amount: "$1.000" },
      };
      const value = table === 'evolutions' && column === 'status' ? 'anulada' : readableValues[table]?.[column] ?? `PROPIA-${table}-${column}`;
      if (!text.includes(value)) missing.push(`${table}.${column}`);
    }
  }
  assert.deepEqual(missing, []);
  assert.doesNotMatch(text, /OTRAFICHA|AJENA/);
  assert.doesNotMatch(text, /PROPIA-(evolutions-request_id|budgets-creation_request_id|payments-request_id|consent_signatures-token_hash|calendar_events-google_event_id|clinical_images-object_key)/);
  assert.ok(!text.includes(PNG.split(',')[1]), 'la imagen de la firma no va dentro del documento');
  assert.match(text, /Firma 150 - documento 105\.png/);
});

function seedRecord(app) {
  app.evolve('Control sintético.');
  app.sqlite.exec("INSERT INTO budgets (id, owner_id, patient_id, title, items, status, created_at) VALUES (1, 'owner', 1, 'Plan sintético', '[{\"label\":\"Prestación sintética\",\"amount\":45000}]', 'abierto', '2026-01-02')");
  app.insert('payments', { id: 1, owner_id: 'owner', patient_id: 1, budget_id: 1, amount: 45000, method: 'efectivo', concept: 'Abono', paid_on: '2026-02-03', created_at: '2026-02-03' });
  app.insert('payment_allocations', { owner_id: 'owner', payment_id: 1, budget_id: 1, item_index: 0, item_label: 'Prestación sintética', amount: 45000, created_at: '2026-02-03' });
  const endo = JSON.stringify({ version: 1, cases: [{ id: 'c', tooth: 36, openedOn: '2026-01-05', pulpal: 'Necrosis pulpar', canals: [{ id: 'k', name: 'MV', workingLength: 19.5 }], sessions: [] }] });
  app.insert('endodontic_records', { owner_id: 'owner', patient_id: 1, data: endo, finished: 0, updated_at: '2026-01-05' });
  app.insert('endodontic_versions', { owner_id: 'owner', patient_id: 1, day: '2026-01-05', saved_at: '2026-01-05T10:00:00Z', data: endo });
  app.insert('orthodontic_plans', { owner_id: 'owner', patient_id: 1, data: JSON.stringify({ version: 1, plan: { objective: 'Objetivo sintético', estimatedMonths: 18 }, controls: [] }), finished: 0, updated_at: '2026-01-05' });
  app.insert('patient_profiles', { owner_id: 'owner', patient_id: 1, data: JSON.stringify({ city: 'Ciudad Sintética', companions: [{ name: 'Persona Sintética', phone: '1' }] }), updated_at: '2026-01-05' });
  app.insert('patient_alerts', { owner_id: 'owner', patient_id: 1, kind: 'medica', text: 'Alerta sintética', created_at: '2026-01-05', updated_at: '2026-01-05' });
  app.insert('evolution_removals', { owner_id: 'owner', patient_id: 1, evolution_id: 99, clinical_date: '2026-01-03', title: 'Retirada sintética', body: 'Texto retirado sintético.', diagnoses: '[]', reason: 'error del sistema', removed_by: 'prueba@example.test', removed_at: '2026-01-04T12:00:00Z' });
  app.insert('evolution_edits', { owner_id: 'owner', patient_id: 1, evolution_id: 1, previous_title: 'Antes', previous_body: 'Texto anterior sintético.', edited_by: 'prueba@example.test', edited_at: '2026-01-04T12:00:00Z' });
  app.insert('appointments', { id: 1, owner_id: 'owner', patient_id: 1, day: '2026-03-04', time: '10:30', reason: 'Control', created_at: '2026-01-05', professional: 'Profesional Sintético' });
  app.insert('appointment_attendance', { owner_id: 'owner', source: 'app', ref_id: 1, status: 'inasistida', updated_at: '2026-03-04' });
  app.insert('calendar_events', { id: 1, owner_id: 'owner', patient_id: 1, calendar_id: 'c', google_event_id: 'e', title: 'Cita sintética', start_at: '2026-04-05T14:00:00Z', end_at: '2026-04-05T15:00:00Z', source_time_zone: 'America/Santiago', status: 'confirmed', all_day: 0, imported_at: '2026-01-01' });
}

test('el documento legible muestra las partes nuevas', async () => {
  const app = await fullClinic();
  seedRecord(app);
  const { markdown } = await app.getDriveSnapshot('owner', 1);
  for (const expected of [
    /## Pagos[\s\S]*03-02-2026 \| \$45\.000 \| efectivo \| Abono \| Plan sintético/, /\$45\.000 a «Prestación sintética»/,
    /## Endodoncia[\s\S]*\*\*Pieza:\*\* 3\.6[\s\S]*Necrosis pulpar[\s\S]*\*\*Longitud de trabajo \(mm\):\*\* 19\.5/,
    /## Ortodoncia[\s\S]*Objetivo sintético[\s\S]*\*\*Meses estimados:\*\* 18/, /## Ficha ampliada[\s\S]*Ciudad Sintética[\s\S]*Persona Sintética/,
    /## Alertas[\s\S]*Alerta sintética/, /## Evoluciones eliminadas[\s\S]*Retirada sintética[\s\S]*\*\*Eliminada\*\* el 04-01-2026[\s\S]*Texto retirado sintético\./,
    /## Correcciones de evoluciones[\s\S]*Texto anterior sintético\./, /04-03-2026 10:30 · Control · Profesional Sintético/,
    /## Citas de la agenda[\s\S]*05-04-2026 · Cita sintética/, /## Asistencia[\s\S]*04-03-2026 10:30 · inasistida/,
  ]) assert.match(markdown, expected);
});

test('la copia no cambia por marcas automáticas: solo cuando cambia lo registrado', async () => {
  const app = await fullClinic();
  seedRecord(app);
  const { digest } = await app.getDriveSnapshot('owner', 1);
  app.sqlite.exec("UPDATE calendar_events SET imported_at = '2027-01-01', source_updated_at = '2027-01-01', needs_patient = 0");
  app.sqlite.exec("UPDATE endodontic_records SET updated_at = '2027-01-01'");
  app.sqlite.exec("INSERT INTO endodontic_versions (owner_id, patient_id, day, saved_at, data) SELECT owner_id, patient_id, day, '2027-01-01', data FROM endodontic_versions");
  app.sqlite.exec('ALTER TABLE payments ADD COLUMN columna_nueva TEXT');
  assert.equal((await app.getDriveSnapshot('owner', 1)).digest, digest);
  app.sqlite.exec("UPDATE appointment_attendance SET status = 'atendida'");
  assert.notEqual((await app.getDriveSnapshot('owner', 1)).digest, digest);
});

test('una ficha sin esas partes, o en una base donde aún no se crean sus tablas, se copia igual', async () => {
  const app = await clinic();
  const { documentText } = await app.getDriveSnapshot('owner', 1);
  assert.doesNotMatch(documentText, /"additional"|## Pagos|## Endodoncia/);
});

for (const [name, broken] of [['la lectura de las demás partes', /^BATCH .*FROM payments WHERE/], ['la lista de tablas', /sqlite_master/]]) {
  test(`si falla ${name}, la ficha no se da por respaldada`, async () => {
    const app = await fullClinic();
    seedRecord(app);
    app.d1.broken = broken;
    const response = await app.syncGoogleDrive(app.user, { patientId: 1 });
    assert.equal(response.results[0].saved, false);
    assert.equal(app.count('drive_backups'), 0);
    assert.equal((await app.status()).failures.length, 1);
  });
}

test('un dato dañado en endodoncia avisa sin copiar su contenido al aviso', async () => {
  const app = await fullClinic();
  app.insert('endodontic_records', { owner_id: 'owner', patient_id: 1, data: '{"x": TEXTO-SINTETICO', finished: 0, updated_at: 'x' });
  const response = await app.syncGoogleDrive(app.user, { patientId: 1 });
  const status = await app.status();
  assert.match(status.failures[0].reason, /formato dañado \(endodoncia\)/);
  assert.doesNotMatch(JSON.stringify([response, status]), /TEXTO-SINTETICO/);
});

const sign = (app, image = PNG) => {
  app.insert('patient_documents', { id: 1, owner_id: 'owner', patient_id: 1, kind: 'consentimiento', title: 'Consentimiento sintético', content: '{}', status: 'emitido', created_by: 'u', created_at: '2026-01-01' });
  app.insert('consent_signatures', { id: 1, document_id: 1, owner_id: 'owner', patient_id: 1, status: 'firmado', signer_name: 'Firmante Sintético', image, signed_at: '2026-01-02', method: 'presencial', signature_hash: 'a'.repeat(64), created_at: '2026-01-02' });
};

for (const account of ['principal', 'adicional']) {
  test(`la imagen de la firma se copia como archivo y se verifica (cuenta ${account})`, async () => {
    const app = await fullClinic();
    if (account === 'adicional') { await app.runScheduledDriveBackup(); await app.addMirror(); }
    sign(app);
    app.attach(1, 3);
    for (let pass = 0; pass < 4; pass++) await app.runScheduledDriveBackup();
    const accounts = account === 'principal' ? 1 : 2;
    const signatures = [...app.google.files.values()].filter(file => file.name === 'Firma 1 - documento 1.png');
    assert.equal(signatures.length, accounts);
    assert.equal(signatures[0].size, String(Buffer.from(PNG.split(',')[1], 'base64').length));
    assert.equal(app.files('attachment'), 4 * accounts, 'nada se sube dos veces');
    assert.equal((await app.status()).failures.length, 0);
    assert.equal((await app.getDriveSnapshot('owner', 1)).pending, false);
  });
}

test('una firma dañada avisa y la ficha no se da por respaldada', async () => {
  const app = await fullClinic();
  sign(app, 'data:image/png;base64,***');
  await app.syncGoogleDrive(app.user, { patientId: 1 });
  assert.match((await app.status()).failures[0].reason, /imagen de una firma está dañada/);
  assert.equal(app.count('drive_backups'), 0);
});

test('una ficha que no cabe con sangrías se copia sin ellas, completa', async () => {
  const app = await fullClinic();
  for (let id = 1; id <= 5000; id++) app.insert('payments', { id, owner_id: 'owner', patient_id: 1, amount: 1000, method: 'efectivo', concept: 'Abono', paid_on: '2026-02-03', created_at: '2026-02-03' });
  const { documentText } = await app.getDriveSnapshot('owner', 1);
  assert.ok(documentText.length <= app.MAX_BACKUP_CHARS);
  const record = JSON.parse(documentText.split('```json\n')[1].split('\n```')[0]);
  assert.equal(record.additional.payments.length, 5000);
  assert.ok(!documentText.includes('```json\n{\n'), 'se escribió compacto');
});

test('la copia legible no inventa una cancelación ni corre el día de un evento de día completo', async () => {
  const app = await fullClinic();
  const event = (id, values) => app.insert('calendar_events', { id, owner_id: 'owner', patient_id: 1, calendar_id: 'g:sub:c', google_event_id: 'e' + id, source_time_zone: 'America/Santiago', imported_at: 'x', ...values });
  event(1, { title: 'Control sintético', start_at: '2026-03-10T15:00:00.000Z', end_at: '2026-03-10T15:30:00.000Z', status: 'confirmed', all_day: 0 });
  event(2, { title: 'Día completo sintético', start_at: '2026-07-15T03:00:00.000Z', end_at: '2026-07-16T03:00:00.000Z', status: 'confirmed', all_day: 1 });
  app.insert('appointment_attendance', { owner_id: 'owner', source: 'cal', ref_id: 2, status: 'atendida', updated_at: 'x' });
  await app.removeCalendarConnection('owner', 'sub');
  const { markdown } = await app.getDriveSnapshot('owner', 1);
  assert.match(markdown, /10-03-2026 · Control sintético · no vigente en la agenda sincronizada/);
  assert.match(markdown, /15-07-2026 · Día completo sintético/);
  assert.match(markdown, /15-07-2026 · atendida/);
  assert.doesNotMatch(markdown, /cancelada|14-07-2026/);
});

test('un consentimiento firmado sin la imagen de la firma no se da por respaldado', async () => {
  const app = await fullClinic();
  sign(app, '');
  await app.syncGoogleDrive(app.user, { patientId: 1 });
  assert.match((await app.status()).failures[0].reason, /figura firmado y no tiene la imagen/);
  assert.equal(app.count('drive_backups'), 0);
});

test('un documento anulado lo dice en la copia, y la llave de su verificación no sale', async () => {
  const app = await fullClinic();
  app.insert('patient_documents', { id: 1, owner_id: 'owner', patient_id: 1, kind: 'certificado', title: 'Certificado sintético', content: '{}', status: 'anulado', created_by: 'u', created_at: '2026-01-01', verify_token: 'LLAVE-SINTETICA', revoked_at: '2026-02-05T15:00:00Z', revoked_reason: 'anulado' });
  const { documentText } = await app.getDriveSnapshot('owner', 1);
  assert.match(documentText, /Cada documento indica su estado/);
  assert.match(documentText, /\*\*Anulado:\*\* 05-02-2026/);
  assert.doesNotMatch(documentText, /LLAVE-SINTETICA|guardados como borradores/);
});

for (const [name, add] of [['una imagen', app => app.attach(1, 1)], ['una firma', app => sign(app)]]) {
  test(`una confirmación externa no declara copiada una ficha con ${name}`, async () => {
    const app = await fullClinic();
    add(app);
    const { digest } = await app.getDriveSnapshot('owner', 1);
    const answer = await app.confirmExternalSnapshot('owner', 1, 'documento-sintetico', digest, null);
    assert.equal(answer.saved, false);
    assert.equal(answer.hasFiles, true);
    assert.equal(app.count('drive_backups'), 0);
  });
}

test('una confirmación externa sigue valiendo para una ficha sin archivos, y la herramienta MCP usa esa vía', async () => {
  const app = await fullClinic();
  const { digest } = await app.getDriveSnapshot('owner', 1);
  assert.equal((await app.confirmExternalSnapshot('owner', 1, 'documento-sintetico', digest, null)).saved, true);
  const route = readFileSync(new URL('app/mcp/route.ts', root), 'utf8');
  assert.match(route, /return confirmExternalSnapshot\(/);
  assert.doesNotMatch(route, /confirmDriveSnapshot/);
});

test('si revisar la cola sale caro, la cuenta principal igual avanza aunque haya copias adicionales', async () => {
  const app = await fullClinic(25);
  await app.addMirror();
  app.d1.broken = /^BATCH .*drive_backups/;
  for (let pass = 0; pass < 3; pass++) { app.d1.queries = 0; await app.runScheduledDriveBackup(); assert.ok(app.d1.queries < 1000, String(app.d1.queries)); }
  assert.ok(app.count('drive_backups') >= 3, String(app.count('drive_backups')));
  assert.ok(app.count('drive_mirror_backups') > 0);
});

