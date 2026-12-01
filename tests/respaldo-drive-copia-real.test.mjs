import test from 'node:test';
import assert from 'node:assert/strict';
import { clinic } from './helpers/drive-clinic.mjs';

// La copia completa de punta a punta. Todas las fichas son sintéticas.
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
