import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { resolveOwner, resolveOwnerWithRegistration } from '../app/access-owners.ts';
import { aboutPage, privacyPage } from '../lib/public-pages.ts';
import { contactRoute } from '../lib/contact-web.ts';
import * as portada from '../lib/portada-page.ts';
import * as googleLogin from '../lib/google-login.ts';
import * as sessionStore from '../lib/session-store.ts';
import { DatabaseSync } from 'node:sqlite';
import * as clinicTeamDb from '../app/clinic-team-db.ts';
import * as clinicTeam from '../lib/clinic-team.ts';
import * as rolePolicy from '../lib/role-policy.ts';
import * as buildAssets from '../lib/build-assets.ts';
import * as nizaTask from '../lib/niza-task.ts';
import * as loginCode from '../lib/login-code.ts';
import * as emailLogin from '../lib/email-login.ts';
import * as passkey from '../lib/passkey.ts';
import * as passkeyPages from '../lib/passkey-pages.ts';
import * as passkeyStore from '../lib/passkey-store.ts';
import * as consentCsp from '../lib/oauth-consent-csp.ts';
import * as installApp from '../lib/install-app.ts';
import * as intakeInvite from '../lib/intake-invite.ts';
import * as invitePageModule from '../lib/invite-page.ts';
import * as clinicianProfile from '../lib/clinician-profile.ts';

import * as diagnosticDb from '../app/niza-learning-db.ts';
// La biblioteca real necesita únicamente la clase base de Workers para cargarse en Node.
const libSource = readFileSync(new URL(import.meta.resolve('@cloudflare/workers-oauth-provider')), 'utf8')
  .replace('import { WorkerEntrypoint } from "cloudflare:workers";','class WorkerEntrypoint {}');
const oauthLib = await import('data:text/javascript;base64,'+Buffer.from(libSource).toString('base64'));
const source = readFileSync(new URL('../worker.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const ownerId = 'synthetic-owner-id-00001';
const email = 'training@example.test';
const env = { CLINIC_OWNERS: JSON.stringify({ [email]: { ownerId, name: 'Prueba' } }), ACCESS_POLICY_AUD: 'audience-test', ACCESS_TEAM_DOMAIN: 'https://synthetic-team.cloudflareaccess.com' };

function worker(options = {}) {
  const exported = {};
  let forwarded = 0;
  let handlers;
  const imports = {
    './app/niza-learning-db': diagnosticDb,
    '@cloudflare/workers-oauth-provider': {
      ...oauthLib,
      AuthorizationError: class AuthorizationError extends Error {},
      OAuthProvider: class OAuthProviderMock {
        constructor(options) { handlers = options; }
        fetch(request, env, context) { return handlers.defaultHandler.fetch(request, env, context); }
      },
    },
    jose: { createRemoteJWKSet: () => ({}), jwtVerify: async () => { throw new Error('invalid token'); } },
    'vinext/server/fetch-handler': { __esModule: true, default: { fetch: async request => {
      forwarded++;
      return Response.json({ owner: request.headers.get('oai-authenticated-user-id'), clinic: request.headers.get('x-clinic-access-owner-id'), ...(request.headers.get('x-clinic-personal-id') ? { personal: request.headers.get('x-clinic-personal-id'), role: request.headers.get('x-clinic-space-role') } : {}) });
    } } },
    './app/access-owners': { resolveOwner, resolveOwnerWithRegistration },
    './lib/public-pages': { aboutPage, privacyPage },
    './lib/contact-web': { contactRoute },
    './lib/oauth-consent-csp': consentCsp,
    './lib/portada-page': portada,
    './lib/google-login': googleLogin,
    './lib/session-store': sessionStore,
    './lib/install-app': installApp,
    './app/clinic-team-db': clinicTeamDb,
    './lib/clinic-team': clinicTeam,
    './lib/intake-invite': intakeInvite,
    './lib/invite-page': invitePageModule,
    './lib/clinician-profile': clinicianProfile,
    './app/clinic-profile-db': { loadClinic: async () => ({ clinicName: 'Clínica Norte' }) },
    './app/clinician-profile-db': { loadProfile: async (id) => (id === CLINICA ? { firstName: 'Luis', lastName: 'Rodríguez', rut: '', specialty: '', extraTitles: '', clinicName: '', country: 'Chile', title: 'dr' } : null) },
    './lib/role-policy': rolePolicy,
    './lib/niza-task': nizaTask,
    './lib/build-assets': buildAssets,
    './lib/login-code': loginCode,
    './lib/email-login': emailLogin,
    './lib/passkey': passkey,
    './lib/passkey-pages': passkeyPages,
    './lib/passkey-store': passkeyStore,
    './app/passkey-routes': { passkeyAllowed: (userAgent, shared) => passkey.isPhoneUserAgent(userAgent) && !shared, handlePasskeyRoute: options.handlePasskeyRoute ?? (async () => null) },
    './app/login-code-mail': { sendLoginCode: options.sendLoginCode ?? (async () => ({ status: 'sent', from: 'sistema@example.test' })) },
  };
  runInNewContext(compiled, { exports: exported, require: name => { assert.ok(name in imports, name); return imports[name]; }, Request, Response, Headers, URL, URLSearchParams, Map, atob, btoa, console, crypto, TextEncoder, TextDecoder, Date, fetch: options.fetch ?? (async () => { throw new Error('sin red en pruebas'); }) });
  return {
    fetch: (request, requestEnv, context) => exported.default.fetch(request, requestEnv, context),
    mcp: (request, requestEnv, context) => handlers.apiHandler.fetch(request, requestEnv, context),
    count: () => forwarded,
  };
}

const request = path => new Request(`https://example.test${path}`, { headers: { 'oai-authenticated-user-id': 'forged-owner', 'x-clinic-access-owner-id': 'forged-owner' } });
const access = (identity, aud = 'audience-test') => ({ access: { aud, getIdentity: async () => identity } });

test('MCP solo recibe el propietario ligado a la concesión OAuth', async () => {
  const instance = worker();
  const response = await instance.mcp(request('/mcp'), env, { props: { ownerId } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { owner: ownerId, clinic: null });
  assert.equal(instance.count(), 1);
});

test('el enlace corto de preingreso es público y llega a la app sin identidad falsificada', async () => {
  const instance = worker();
  const response = await instance.fetch(request('/ingreso/clinica-demo-k7m3pq9x'), env, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { owner: null, clinic: null });
  assert.equal(instance.count(), 1);
});

test('/contacto es público y no delega a la aplicación', async () => {
  const instance = worker();
  const response = await instance.fetch(request('/contacto'), env, {});
  assert.equal(response.status, 200);
  assert.match(await response.text(), /action="\/contacto"/);
  assert.equal(instance.count(), 0);
});

test('el handler MCP rechaza una concesión sin propietario', async () => {
  const instance = worker();
  const response = await instance.mcp(request('/mcp'), env, {});
  assert.equal(response.status, 401);
  assert.equal(instance.count(), 0);
});

test('sin Access, con audiencia incorrecta o identidad no autorizada, la aplicación no se delega', async () => {
  for (const context of [{}, access({ email }, 'wrong-audience'), access({ email: 'other@example.test' })]) {
    const instance = worker();
    const response = await instance.fetch(request('/api/clinical'), env, context);
    assert.equal(response.status, 401);
    assert.equal(instance.count(), 0);
  }
});

test('una aserción JWT inválida no permite suplantar la identidad', async () => {
  const instance = worker();
  const payload = Buffer.from(JSON.stringify({ iss: 'https://example.cloudflareaccess.com' })).toString('base64url');
  const req = new Request('https://example.test/api/clinical', { headers: { 'Cf-Access-Jwt-Assertion': `x.${payload}.x`, 'oai-authenticated-user-id': 'forged-owner' } });
  const response = await instance.fetch(req, env, {});
  assert.equal(response.status, 401);
  assert.equal(instance.count(), 0);
});

test('la identidad de Access y la identidad MCP se inyectan solo en sus respectivos handlers', async () => {
  const instance = worker();
  const accessResponse = await instance.fetch(request('/api/clinical'), env, access({ email }));
  assert.deepEqual(await accessResponse.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' });
  const mcpResponse = await instance.mcp(request('/mcp'), env, { props: { ownerId } });
  assert.deepEqual(await mcpResponse.json(), { owner: ownerId, clinic: null });
  assert.equal(instance.count(), 2);
});

test('las páginas /acerca y /privacidad son públicas y no delegan a la aplicación', async () => {
  const w = worker();
  for (const path of ['/acerca', '/privacidad']) {
    const response = await w.fetch(new Request(`https://example.test${path}`), env, {});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
  }
  assert.equal(w.count(), 0);
  const posted = await w.fetch(new Request('https://example.test/privacidad', { method: 'POST' }), env, {});
  assert.equal(posted.status, 401);
});

const googleEnv = { ...env, GOOGLE_DRIVE_CLIENT_ID: 'id-cliente', GOOGLE_DRIVE_CLIENT_SECRET: 'secreto-cliente' };
const sessionCookie = async (sessionEmail, secret = 'google-client:secreto-cliente', exp = Date.now() + 60_000) =>
  'sd_session=' + await googleLogin.signSession({ email: sessionEmail, name: '', exp }, secret);

test('con sesión de Google válida se delega con el propietario de ese correo; nunca con el que mande el navegador', async () => {
  const instance = worker();
  const req = new Request('https://example.test/api/clinical', { headers: { Cookie: await sessionCookie(email), 'x-clinic-access-owner-id': 'forged-owner', 'oai-authenticated-user-id': 'forged-owner' } });
  const response = await instance.fetch(req, googleEnv, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' });
});

test('una sesión falsificada, vencida o firmada con otro secreto no entra', async () => {
  for (const value of [await sessionCookie(email, 'otro-secreto'), await sessionCookie(email, undefined, Date.now() - 1), 'sd_session=basura.firma']) {
    const instance = worker();
    const response = await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: value } }), googleEnv, {});
    assert.equal(response.status, 401);
    assert.equal(instance.count(), 0);
  }
});

test('sin sesión, una página muestra la portada y no delega; el botón inicia Google con estado', async () => {
  const instance = worker();
  const page = await instance.fetch(new Request('https://example.test/', { headers: { Accept: 'text/html' } }), googleEnv, {});
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Entrar a mi consulta[\s\S]*Entrar a una clínica/);
  assert.equal(instance.count(), 0);
  const start = await instance.fetch(new Request('https://example.test/auth/google'), googleEnv, {});
  assert.equal(start.status, 302);
  const location = new URL(start.headers.get('location'));
  assert.equal(location.hostname, 'accounts.google.com');
  assert.match(start.headers.get('set-cookie'), /sd_oauth_state=/);
  assert.match(start.headers.get('set-cookie'), /gd_entrada=personal/, 'sin elegir puerta, se entra a la consulta personal');
  const clinicStart = await instance.fetch(new Request('https://example.test/auth/google?entrada=clinica'), googleEnv, {});
  assert.match(clinicStart.headers.get('set-cookie'), /gd_entrada=clinica/);
  const sharedStart = await instance.fetch(new Request('https://example.test/auth/google?entrada=personal&equipo=compartido'), googleEnv, {});
  const sharedCookies = sharedStart.headers.get('set-cookie');
  assert.match(sharedCookies, /sd_oauth_shared=1; .*Max-Age=600/);
  assert.match(sharedCookies, /gd_entrada=personal; Path=\/; HttpOnly; Secure; SameSite=Lax(,|$)/, 'la puerta elegida tampoco persiste en un equipo compartido');
  assert.doesNotMatch(sharedCookies, /gd_entrada=personal;[^,]*Max-Age/);
  assert.match(start.headers.get('set-cookie'), /sd_oauth_shared=; .*Max-Age=0/, 'sin pedirlo, no se marca equipo compartido');
  const badState = await instance.fetch(new Request('https://example.test/auth/google/callback?code=x&state=otro', { headers: { Cookie: 'sd_oauth_state=esperado' } }), googleEnv, {});
  assert.equal(badState.headers.get('location'), '/?error=vencido');
  const out = await instance.fetch(new Request('https://example.test/auth/salir'), googleEnv, {});
  assert.match(out.headers.get('set-cookie'), /sd_session=; .*Max-Age=0/);
  const door = await instance.fetch(new Request('https://example.test/auth/entrada?tipo=clinica'), googleEnv, {});
  assert.equal(door.headers.get('location'), '/');
  assert.match(door.headers.get('set-cookie'), /gd_entrada=clinica/);
});

// ---------- Equipo de la clínica: el espacio de datos sale de la membresía guardada, nunca del navegador ----------

const CLINICA = 'clinica-titular-000001';
function fakeDb(rows, { fail = false } = {}) {
  const statement = (sql) => {
    let bound = [];
    const self = {
      bind: (...values) => { bound = values; return self; },
      run: async () => { if (fail) throw new Error('D1 caída'); return {}; },
      first: async () => null,
      all: async () => {
        if (fail) throw new Error('D1 caída');
        if (/FROM clinic_members WHERE clinic_id = \?/.test(sql)) return { results: rows.filter(r => r.clinic_id === bound[0]) };
        if (!/FROM clinic_members WHERE email = \?/.test(sql)) return { results: [] };
        return { results: rows.filter(r => r.email === bound[0] && ['invitada', 'activa'].includes(r.status)) };
      },
    };
    return self;
  };
  return { prepare: statement };
}
const row = (over = {}) => ({ clinic_id: CLINICA, email, role: 'dentista', status: 'activa', invited_by: CLINICA, invited_at: '2026-11-01T00:00:00Z', expires_at: '2026-11-15T00:00:00Z', accepted_at: '2026-11-02T00:00:00Z', revoked_at: null, member_id: ownerId, name: '', ...over });
const clinicReq = async (extraCookie = '', extraHeaders = {}) => new Request('https://example.test/api/clinical', { headers: { Cookie: (await sessionCookie(email)) + extraCookie, ...extraHeaders } });

test('equipo: por «Entrar a una clínica», un miembro activo trabaja en la clínica, con su id personal y su rol', async () => {
  const instance = worker();
  const response = await instance.fetch(await clinicReq('; gd_entrada=clinica'), { ...googleEnv, DB: fakeDb([row()]) }, {});
  assert.deepEqual(await response.json(), { owner: null, clinic: CLINICA, personal: ownerId, role: 'dentista' });
});

test('equipo: por «Entrar a mi consulta» (o sin puerta elegida) nunca se abre la clínica, aunque la cookie la pida', async () => {
  for (const extra of ['; gd_entrada=personal; gd_espacio=' + CLINICA, '; gd_espacio=' + CLINICA, '']) {
    const response = await worker().fetch(await clinicReq(extra), { ...googleEnv, DB: fakeDb([row()]) }, {});
    assert.deepEqual(await response.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' }, extra);
  }
  const forced = await worker().fetch(await clinicReq('; gd_entrada=clinica; gd_espacio=' + encodeURIComponent(ownerId)), { ...googleEnv, DB: fakeDb([row()]) }, {});
  assert.equal((await forced.json()).clinic, CLINICA, 'en la puerta de clínica, la cookie personal no abre la consulta');
});

test('equipo: puede volver a su espacio personal con la cookie; una invitación pendiente no da acceso', async () => {
  const personal = await worker().fetch(await clinicReq('; gd_espacio=' + encodeURIComponent(ownerId)), { ...googleEnv, DB: fakeDb([row()]) }, {});
  assert.equal((await personal.json()).clinic, ownerId);
  const pending = await worker().fetch(await clinicReq(), { ...googleEnv, DB: fakeDb([row({ status: 'invitada', accepted_at: null })]) }, {});
  assert.deepEqual(await pending.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' });
});

test('equipo: revocado, la cookie de la clínica ya no abre sus fichas; ni se puede forjar espacio o rol por cabecera', async () => {
  const revoked = await worker().fetch(await clinicReq('; gd_espacio=' + CLINICA, { 'x-clinic-personal-id': 'forjado', 'x-clinic-space-role': 'admin', 'x-clinic-access-owner-id': CLINICA }), { ...googleEnv, DB: fakeDb([row({ status: 'revocada' })]) }, {});
  assert.deepEqual(await revoked.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' });
});

test('invitación: la página del enlace muestra la clínica y el rol, fija el correo y recuerda la invitación; sin sesión no abre la app', async () => {
  const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const invited = 'asistente@example.test';
  const db = fakeDb([row({ email: invited, role: 'asistente', status: 'invitada', accepted_at: null, member_id: null, expires_at: future })]);
  const link = clinicTeam.inviteLink('https://example.test', CLINICA, invited);
  const instance = worker();
  const response = await instance.fetch(new Request(link, { headers: { Accept: 'text/html' } }), { ...googleEnv, DB: db }, {});
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Clínica Norte/);
  assert.match(html, /como <strong>asistente<\/strong>/);
  assert.match(html, /asistente@example\.test/);
  assert.doesNotMatch(html, /Comenzar gratis|Entrar a mi consulta/);
  assert.equal(instance.count(), 0, 'la página no delega a la app ni necesita sesión');
  const remembered = response.headers.getSetCookie().find(value => value.startsWith('gd_invitacion='));
  assert.ok(remembered && /HttpOnly/.test(remembered), 'recuerda la invitación para aceptarla al terminar el ingreso');
  assert.deepEqual(clinicTeam.readInviteCookie(remembered.split(';')[0].slice('gd_invitacion='.length)), { clinicId: CLINICA, email: invited });
  assert.match(response.headers.get('Content-Security-Policy'), /default-src 'none'/);

  const expired = await worker().fetch(new Request(link), { ...googleEnv, DB: fakeDb([row({ email: invited, role: 'asistente', status: 'invitada', accepted_at: null, expires_at: '2020-01-01T00:00:00Z' })]) }, {});
  assert.match(await expired.text(), /ya venció/);
  assert.ok(!expired.headers.getSetCookie().some(value => value.startsWith('gd_invitacion=')), 'una vencida no se recuerda');
  const unknown = await worker().fetch(new Request('https://example.test/invitacion?c=otra&e=nadie%40example.test'), { ...googleEnv, DB: db }, {});
  assert.equal(unknown.status, 404);
  assert.match(await unknown.text(), /ya no está vigente/);
});

test('invitación: con una sesión abierta del mismo correo entra directo por la puerta de la clínica', async () => {
  const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const db = fakeDb([row({ status: 'invitada', accepted_at: null, member_id: null, expires_at: future })]);
  const link = clinicTeam.inviteLink('https://example.test', CLINICA, email);
  const response = await worker().fetch(new Request(link, { headers: { Cookie: await sessionCookie(email) } }), { ...googleEnv, DB: db }, {});
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('Location'), '/');
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.some(value => value.startsWith('gd_entrada=clinica')) && cookies.some(value => value.startsWith('gd_invitacion=')));
  const other = await worker().fetch(new Request(link, { headers: { Cookie: await sessionCookie('otra@example.test') } }), { ...googleEnv, DB: db }, {});
  assert.equal(other.status, 200, 'con otra cuenta abierta muestra la página para entrar con el correo invitado');
});

test('invitación: Google recibe el correo invitado como sugerencia', async () => {
  const response = await worker().fetch(new Request('https://example.test/auth/google?entrada=clinica&correo=Asistente%40Example.test'), googleEnv, {});
  const target = new URL(response.headers.get('Location'));
  assert.equal(target.searchParams.get('login_hint'), 'asistente@example.test');
  assert.ok(response.headers.getSetCookie().some(value => value.startsWith('gd_entrada=clinica')));
  const plain = await worker().fetch(new Request('https://example.test/auth/google?entrada=personal&correo=basura'), googleEnv, {});
  assert.equal(new URL(plain.headers.get('Location')).searchParams.get('login_hint'), null);
});

test('recepción y asistente no pasan a una consulta personal; el dentista invitado sí puede', async () => {
  const support = await worker().fetch(new Request('https://example.test/auth/entrada?tipo=personal', { headers: { Cookie: await sessionCookie(email) } }), { ...googleEnv, DB: fakeDb([row({ role: 'asistente' })]) }, {});
  assert.ok(support.headers.getSetCookie().some(value => value.startsWith('gd_entrada=clinica')));
  const dentist = await worker().fetch(new Request('https://example.test/auth/entrada?tipo=personal', { headers: { Cookie: await sessionCookie(email) } }), { ...googleEnv, DB: fakeDb([row()]) }, {});
  assert.ok(dentist.headers.getSetCookie().some(value => value.startsWith('gd_entrada=personal')));
});

const apiReq = async (path, method = 'GET', cookieExtra = '; gd_entrada=clinica') => new Request('https://example.test' + path, { method, headers: { Cookie: (await sessionCookie(email)) + cookieExtra, ...(method !== 'GET' ? { Origin: 'https://example.test', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' } : {}) }, ...(method !== 'GET' ? { body: '{}' } : {}) });

test('roles: Recepción no llega a rutas clínicas (403 en el Worker), sí a agenda, presupuestos y pagos', async () => {
  const db = fakeDb([row({ role: 'recepcion' })]);
  for (const [path, method] of [['/api/anamnesis', 'GET'], ['/api/images/5', 'GET'], ['/api/images', 'POST'], ['/api/dictation/structure', 'POST'], ['/api/documentos', 'GET'], ['/api/endodontics', 'GET'], ['/api/clinical/export', 'GET'], ['/api/box', 'POST'], ['/api/equipo', 'GET', 'x'], ['/api/aranceles', 'PUT'], ['/api/audio-transcription', 'POST'], ['/api/drive/connect', 'GET']]) {
    if (path === '/api/equipo') continue;
    const response = await worker().fetch(await apiReq(path, method), { ...googleEnv, DB: db }, {});
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.match((await response.json()).error, /rol/);
  }
  for (const [path, method] of [['/api/clinical', 'GET'], ['/api/clinical', 'POST'], ['/api/agenda-box?from=2026-11-01&to=2026-11-02', 'GET'], ['/api/agenda-box', 'POST'], ['/api/asistencia', 'PUT'], ['/api/dashboard', 'GET'], ['/api/presupuesto/pdf', 'GET'], ['/api/lista-espera', 'POST'], ['/api/equipo', 'POST']]) {
    const response = await worker().fetch(await apiReq(path, method), { ...googleEnv, DB: db }, {});
    assert.equal(response.status, 200, `${method} ${path}`);
    assert.equal((await response.json()).role, 'recepcion');
  }
});

test('roles: Asistente lee la ficha y sube imágenes, pero no cobra, no dicta ni configura', async () => {
  const db = fakeDb([row({ role: 'asistente' })]);
  for (const [path, method] of [['/api/clinical', 'GET'], ['/api/images/5', 'GET'], ['/api/images', 'POST'], ['/api/anamnesis', 'GET'], ['/api/asistencia', 'PUT'], ['/api/agenda-box', 'POST']]) {
    assert.equal((await worker().fetch(await apiReq(path, method), { ...googleEnv, DB: db }, {})).status, 200, `${method} ${path}`);
  }
  for (const [path, method] of [['/api/anamnesis', 'POST'], ['/api/dashboard', 'GET'], ['/api/presupuesto/enviar', 'POST'], ['/api/dictation/structure', 'POST'], ['/api/box', 'POST'], ['/api/images/5', 'DELETE'], ['/api/documentos/emitir', 'POST'], ['/api/lista-espera', 'POST']]) {
    assert.equal((await worker().fetch(await apiReq(path, method), { ...googleEnv, DB: db }, {})).status, 403, `${method} ${path}`);
  }
});

test('roles: el titular y el dentista colaborador no tienen restricciones nuevas', async () => {
  for (const role of ['dentista', 'admin']) {
    const response = await worker().fetch(await apiReq('/api/anamnesis', 'POST'), { ...googleEnv, DB: fakeDb([row({ role })]) }, {});
    assert.equal(response.status, 200, role);
  }
  const personal = await worker().fetch(await apiReq('/api/dictation/structure', 'POST', ''), { ...googleEnv, DB: fakeDb([row({ role: 'recepcion' })]) }, {});
  assert.equal((await personal.json()).role, 'titular', 'en su propia consulta nadie es recepción');
});

test('equipo: si la base falla, se trabaja en el espacio personal (nunca en uno ajeno)', async () => {
  const response = await worker().fetch(await clinicReq('; gd_espacio=' + CLINICA), { ...googleEnv, DB: fakeDb([row()], { fail: true }) }, {});
  assert.equal((await response.json()).clinic, ownerId);
});

test('Access falla cerrado si faltan ACCESS_TEAM_DOMAIN o ACCESS_POLICY_AUD', async () => {
  for (const missing of ['ACCESS_TEAM_DOMAIN', 'ACCESS_POLICY_AUD']) {
    const partial = { ...env }; delete partial[missing];
    const instance = worker();
    const response = await instance.fetch(request('/api/clinical'), partial, access({ email }));
    assert.equal(response.status, 503, missing);
    assert.equal(instance.count(), 0);
  }
});

// ---------- Sesiones propias en D1 (Fase 3) ----------
const sqliteDb = () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec(sessionStore.AUTH_SESSIONS_DDL); raw.exec(sessionStore.AUTH_RATE_DDL);
  return { raw, prepare: sql => ({ bind: (...values) => ({ first: async () => raw.prepare(sql).get(...values) ?? null, run: async () => raw.prepare(sql).run(...values), all: async () => ({ results: raw.prepare(sql).all(...values) }) }) }) };
};

test('sesión v2 en D1: entra, se revoca al salir y la cookie copiada ya no sirve', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const token = await sessionStore.createSession(DB, { email, name: 'Prueba' });
  const instance = worker();
  const withCookie = (path, init = {}) => new Request(`https://example.test${path}`, { ...init, headers: { Cookie: 'sd_session=' + token, ...(init.headers ?? {}) } });
  const ok = await instance.fetch(withCookie('/api/clinical'), { ...googleEnv, DB }, {});
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { owner: null, clinic: ownerId, personal: ownerId, role: 'titular' });
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_sessions WHERE id = ?').get(await sessionStore.sha256Hex(token)).n, 1, 'solo el hash queda en la base');
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_sessions WHERE id = ?').get(token).n, 0);
  const out = await instance.fetch(withCookie('/auth/salir', { headers: { 'Sec-Fetch-Site': 'same-origin' } }), { ...googleEnv, DB }, {});
  assert.equal(out.status, 302);
  assert.match(out.headers.get('set-cookie'), /sd_session=;/);
  const again = await instance.fetch(withCookie('/api/clinical'), { ...googleEnv, DB }, {});
  assert.equal(again.status, 401);
});

test('salir por un enlace de otro sitio no cierra la sesión (CSRF)', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const token = await sessionStore.createSession(DB, { email, name: '' });
  const instance = worker();
  const out = await instance.fetch(new Request('https://example.test/auth/salir', { headers: { Cookie: 'sd_session=' + token, 'Sec-Fetch-Site': 'cross-site' } }), { ...googleEnv, DB }, {});
  assert.equal(out.headers.get('set-cookie'), null);
  assert.equal(DB.raw.prepare('SELECT revoked_at FROM auth_sessions').get().revoked_at, null);
});

test('una escritura desde otro sitio se rechaza antes de tocar la app (CSRF)', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const token = await sessionStore.createSession(DB, { email, name: '' });
  for (const headers of [{ 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'https://malicioso.example' }, { Origin: 'null' }]) {
    const instance = worker();
    const response = await instance.fetch(new Request('https://example.test/api/clinical', { method: 'POST', headers: { Cookie: 'sd_session=' + token, ...headers }, body: '{}' }), { ...googleEnv, DB }, {});
    assert.equal(response.status, 403);
    assert.equal(instance.count(), 0);
  }
  const instance = worker();
  const same = await instance.fetch(new Request('https://example.test/api/clinical', { method: 'POST', headers: { Cookie: 'sd_session=' + token, Origin: 'https://example.test', 'Sec-Fetch-Site': 'same-origin' }, body: '{}' }), { ...googleEnv, DB }, {});
  assert.equal(same.status, 200);
});

test('una cookie firmada antigua sigue entrando y se cambia por una sesión v2 en D1 (nadie tiene que volver a entrar)', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const instance = worker();
  const response = await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: await sessionCookie(email) } }), { ...googleEnv, DB }, {});
  assert.equal(response.status, 200);
  const set = response.headers.get('set-cookie') ?? '';
  assert.match(set, /^sd_session=v2\.[A-Za-z0-9_-]{40,}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_sessions').get().n, 1);
});

test('demasiados intentos de inicio de sesión desde una IP → aviso, sin ir a Google', async () => {
  const DB = sqliteDb();
  const instance = worker();
  let last;
  for (let i = 0; i <= sessionStore.LOGIN_LIMIT; i++) last = await instance.fetch(new Request('https://example.test/auth/google', { headers: { 'CF-Connecting-IP': '203.0.113.9' } }), { ...googleEnv, DB }, {});
  assert.equal(last.headers.get('location'), '/?error=demasiados');
  const other = await instance.fetch(new Request('https://example.test/auth/google', { headers: { 'CF-Connecting-IP': '203.0.113.10' } }), { ...googleEnv, DB }, {});
  assert.match(other.headers.get('location'), /^https:\/\/accounts\.google\.com\//);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_rate_limits WHERE key LIKE ?').get('%203.0.113%').n, 0, 'la IP se guarda solo como hash');
});

test('los archivos del build van directo al asset server sin sesión, y un faltante no queda en caché', async () => {
  const instance = worker();
  const assets = { fetch: async request => new URL(request.url).pathname.endsWith('existe.js') ? new Response('ok', { status: 200 }) : new Response(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } }) };
  const ok = await instance.fetch(new Request('https://speakdent.cl/_next/static/chunks/existe.js'), { ...env, ASSETS: assets }, {});
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Cache-Control'), /immutable/);
  const missing = await instance.fetch(new Request('https://speakdent.cl/_next/static/chunks/falta.js'), { ...env, ASSETS: assets }, {});
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('Cache-Control'), 'no-store');
  assert.equal(instance.count(), 0);
});

test('salir de un equipo compartido muestra cómo cerrar también Google; salir-todo revoca todas las sesiones', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const shared = await sessionStore.createSession(DB, { email, name: '' }, Date.now(), true);
  const own = await sessionStore.createSession(DB, { email, name: '' });
  const instance = worker();
  const out = await instance.fetch(new Request('https://example.test/auth/salir', { headers: { Cookie: 'sd_session=' + shared, 'Sec-Fetch-Site': 'same-origin' } }), { ...googleEnv, DB }, {});
  assert.equal(out.status, 200);
  assert.match(await out.text(), /accounts\.google\.com\/Logout/);
  assert.match(out.headers.get('set-cookie'), /sd_session=; .*Max-Age=0/);
  assert.equal(out.headers.get('cache-control'), 'no-store');
  const everywhere = await instance.fetch(new Request('https://example.test/auth/salir-todo', { headers: { Cookie: 'sd_session=' + own, 'Sec-Fetch-Site': 'same-origin' } }), { ...googleEnv, DB }, {});
  assert.equal(everywhere.status, 200);
  assert.match(await everywhere.text(), /todos tus equipos[\s\S]*accounts\.google\.com\/Logout/);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_sessions WHERE revoked_at IS NULL').get().n, 0);
  const cross = await instance.fetch(new Request('https://example.test/auth/salir-todo', { headers: { Cookie: 'sd_session=' + await sessionStore.createSession(DB, { email, name: '' }), 'Sec-Fetch-Site': 'cross-site' } }), { ...googleEnv, DB }, {});
  assert.equal(cross.headers.get('set-cookie'), null);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM auth_sessions WHERE revoked_at IS NULL').get().n, 1, 'un enlace de otro sitio no cierra sesiones');
});

test('en equipo compartido las respuestas de la app no se guardan en la caché del navegador', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const shared = await sessionStore.createSession(DB, { email, name: '' }, Date.now(), true);
  const instance = worker();
  const res = await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: 'sd_session=' + shared } }), { ...googleEnv, DB }, {});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

// ---------- Código de ingreso por correo ----------
test('entrar con Google deja la sesión pendiente y manda un código al correo; sin el código no hay acceso', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const sent = [];
  const googleFetch = async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'tok' });
    if (u.includes('openidconnect')) return Response.json({ email, email_verified: true, name: 'Prueba' });
    throw new Error('red inesperada: ' + u);
  };
  const instance = worker({ fetch: googleFetch, sendLoginCode: async (to, code, owners) => { sent.push({ to, code, owners }); return { status: 'sent', from: 'x@example.test' }; } });
  const env2 = { ...googleEnv, DB, DEVELOPER_EMAILS: email };
  const callback = await instance.fetch(new Request('https://example.test/auth/google/callback?code=c&state=s', { headers: { Cookie: 'sd_oauth_state=s' } }), env2, {});
  assert.equal(callback.headers.get('location'), '/auth/codigo');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, email);
  assert.match(sent[0].code, /^\d{6}$/);
  assert.ok(sent[0].owners.includes(ownerId));
  const token = /sd_session=(v2\.[^;]+)/.exec(callback.headers.get('set-cookie'))[1];
  const withCookie = (path, init = {}) => new Request(`https://example.test${path}`, { ...init, headers: { Cookie: 'sd_session=' + token, ...(init.headers ?? {}) } });
  const api = await instance.fetch(withCookie('/api/clinical'), env2, {});
  assert.equal(api.status, 401, 'sin código, la API no responde datos');
  const page = await instance.fetch(withCookie('/', { headers: { Accept: 'text/html' } }), env2, {});
  assert.equal(page.headers.get('location'), '/auth/codigo');
  const codePage = await instance.fetch(withCookie('/auth/codigo'), env2, {});
  const html = await codePage.text();
  assert.match(html, /autocomplete="one-time-code"/);
  assert.doesNotMatch(html, new RegExp(email), 'el correo se muestra enmascarado');
  const wrongCode = sent[0].code === '000000' ? '111111' : '000000';
  const wrong = await instance.fetch(withCookie('/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: wrongCode }) }), env2, {});
  assert.equal(wrong.status, 400);
  assert.equal(codePage.headers.get('referrer-policy'), 'same-origin', 'con no-referrer el formulario llegaría con Origin: null');
  // Como lo envía Chrome desde la pantalla del código: mismo sitio y Origin «null».
  const right = await instance.fetch(withCookie('/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: sent[0].code }), headers: { 'Sec-Fetch-Site': 'same-origin', Origin: 'null' } }), env2, {});
  assert.equal(right.status, 302);
  assert.equal(right.headers.get('location'), '/');
  const after = await instance.fetch(withCookie('/api/clinical'), env2, {});
  assert.equal(after.status, 200);
});

test('código: cinco errores cierran la sesión; reenviar respeta la espera; reenviar nunca salta el código', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const instance = worker();
  const env2 = { ...googleEnv, DB };
  const token = await sessionStore.createSession(DB, { email, name: '' }, Date.now(), false, true);
  await sessionStore.setLoginCode(DB, token, '123456');
  const post = (path, body) => instance.fetch(new Request('https://example.test' + path, { method: 'POST', body: new URLSearchParams(body), headers: { Cookie: 'sd_session=' + token } }), env2, {});
  const resend = await post('/auth/codigo/reenviar', {});
  assert.match(await resend.text(), /Espera unos segundos/);
  for (let i = 0; i < 4; i++) assert.equal((await post('/auth/codigo', { codigo: '654321' })).status, 400);
  const last = await post('/auth/codigo', { codigo: '654321' });
  assert.equal(last.headers.get('location'), '/?error=codigo');
  assert.equal((await post('/auth/codigo', { codigo: '123456' })).headers.get('location'), '/?error=codigo', 'después del bloqueo ni el código correcto sirve');
  const cross = await instance.fetch(new Request('https://example.test/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: '1' }), headers: { Cookie: 'sd_session=' + token, 'Sec-Fetch-Site': 'cross-site' } }), env2, {});
  assert.equal(cross.headers.get('location'), '/');

  // Reenviar nunca salta el código, aunque no haya cómo enviarlo.
  const open = worker({ sendLoginCode: async () => ({ status: 'no-sender' }) });
  const pending = await sessionStore.createSession(DB, { email, name: '' }, Date.now() - 60_000, false, true);
  const r = await open.fetch(new Request('https://example.test/auth/codigo/reenviar', { method: 'POST', headers: { Cookie: 'sd_session=' + pending } }), env2, {});
  assert.equal(r.status, 200);
  assert.match(await r.text(), /No pudimos enviar el código/);
  sessionStore.forgetCachedSessions();
  assert.equal((await sessionStore.readSession(DB, pending)).pending, true);
});

test('solo entrar con Google, sin ningún Gmail para enviar el código (app sin configurar), entra sin código', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const googleFetch = async (url) => String(url).includes('oauth2.googleapis.com/token') ? Response.json({ access_token: 'tok' }) : Response.json({ email, email_verified: true, name: 'Prueba' });
  const open = worker({ fetch: googleFetch, sendLoginCode: async () => ({ status: 'no-sender' }) });
  const callback = await open.fetch(new Request('https://example.test/auth/google/callback?code=c&state=s', { headers: { Cookie: 'sd_oauth_state=s' } }), { ...googleEnv, DB }, {});
  assert.equal(callback.headers.get('location'), '/');
});

// ---------- Entrada con correo (sin Google) ----------

const openEnv = (DB) => ({ ...googleEnv, DB, CLINIC_OPEN_REGISTRATION: 'true' });
const same = { 'Sec-Fetch-Site': 'same-origin', Origin: 'null' };
const emailPost = (instance, DB, body, headers = {}, extra = {}) =>
  instance.fetch(new Request('https://example.test/auth/correo', { method: 'POST', body: new URLSearchParams(body), headers: { ...same, ...headers } }), { ...openEnv(DB), ...extra }, {});

test('la portada pide el correo primero, permite el formulario y deja Google como opción', async () => {
  const instance = worker();
  const out = await instance.fetch(new Request('https://example.test/', { headers: { Accept: 'text/html' } }), googleEnv, {});
  const html = await out.text();
  assert.match(html, /action="\/auth\/correo"/);
  assert.match(html, /Continuar con Google/);
  assert.equal(out.headers.get('referrer-policy'), 'same-origin', 'con no-referrer el formulario llegaría con Origin: null');
  assert.equal(instance.count(), 0);
});

test('entrar con un correo cualquiera: llega un código, sin él no hay acceso y con él se entra; Google nunca interviene', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const sent = [];
  const instance = worker({ sendLoginCode: async (to, code, owners) => { sent.push({ to, code, owners }); return { status: 'sent', from: 'codigo@speakdent.cl' }; }, fetch: async (u) => { throw new Error('no debe usar la red: ' + u); } });
  const out = await emailPost(instance, DB, { correo: '  Colega@Outlook.com ', entrada: 'personal' });
  assert.equal(out.headers.get('location'), '/auth/codigo');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'colega@outlook.com', 'correo normalizado');
  assert.match(sent[0].code, /^\d{6}$/);
  const cookies = out.headers.get('set-cookie');
  const token = /sd_session=(v2\.[^;]+)/.exec(cookies)[1];
  assert.match(cookies, /sd_via=correo/);
  assert.doesNotMatch(cookies, /accounts\.google/);
  const withCookie = (path, init = {}) => new Request('https://example.test' + path, { ...init, headers: { Cookie: 'sd_session=' + token, ...(init.headers ?? {}) } });
  const env2 = openEnv(DB);
  assert.equal((await instance.fetch(withCookie('/api/clinical'), env2, {})).status, 401, 'sin el código la API no responde');
  const page = await instance.fetch(withCookie('/', { headers: { Accept: 'text/html' } }), env2, {});
  assert.equal(page.headers.get('location'), '/auth/codigo');
  const codeHtml = await (await instance.fetch(withCookie('/auth/codigo'), env2, {})).text();
  assert.doesNotMatch(codeHtml, /colega@outlook/, 'el correo se muestra enmascarado');
  const wrong = await instance.fetch(withCookie('/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: sent[0].code === '000000' ? '111111' : '000000' }), headers: same }), env2, {});
  assert.equal(wrong.status, 400);
  const right = await instance.fetch(withCookie('/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: sent[0].code }), headers: same }), env2, {});
  assert.equal(right.headers.get('location'), '/');
  assert.equal((await instance.fetch(withCookie('/api/clinical'), env2, {})).status, 200);
});

test('con correo escrito el código nunca se salta: si no se puede enviar, no se entra', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  for (const result of [{ status: 'no-sender' }, { status: 'failed', reason: 'x' }]) {
    const instance = worker({ sendLoginCode: async () => result });
    const out = await emailPost(instance, DB, { correo: 'otro' + result.status.length + '@outlook.com', entrada: 'personal' });
    assert.equal(out.headers.get('location'), '/auth/codigo?m=envio');
    const token = /sd_session=(v2\.[^;]+)/.exec(out.headers.get('set-cookie'))[1];
    sessionStore.forgetCachedSessions();
    assert.equal((await sessionStore.readSession(DB, token)).pending, true);
    assert.equal((await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: 'sd_session=' + token } }), openEnv(DB), {})).status, 401);
    const resend = await instance.fetch(new Request('https://example.test/auth/codigo/reenviar', { method: 'POST', headers: { Cookie: 'sd_session=' + token, ...same } }), openEnv(DB), {});
    assert.equal(resend.status, 200);
    sessionStore.forgetCachedSessions();
    assert.equal((await sessionStore.readSession(DB, token)).pending, true, 'reenviar tampoco la abre');
  }
});

test('el correo escrito no revela si la cuenta existe: misma respuesta, y sin acceso no se envía nada', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const sent = [];
  const instance = worker({ sendLoginCode: async (to) => { sent.push(to); return { status: 'sent', from: 'codigo@speakdent.cl' }; } });
  const known = await emailPost(instance, DB, { correo: email, entrada: 'personal' });
  const closed = await emailPost(instance, DB, { correo: 'desconocido@outlook.com', entrada: 'personal' }, {}, { CLINIC_OPEN_REGISTRATION: 'false' });
  assert.equal(known.headers.get('location'), '/auth/codigo');
  assert.equal(closed.headers.get('location'), '/auth/codigo', 'misma pantalla exista o no la cuenta');
  assert.deepEqual(sent, [email], 'a quien no tiene acceso no se le envía nada');
  const token = /sd_session=(v2\.[^;]+)/.exec(closed.headers.get('set-cookie'))[1];
  const api = await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: 'sd_session=' + token } }), { ...openEnv(DB), CLINIC_OPEN_REGISTRATION: 'false' }, {});
  assert.equal(api.status, 401);
});

test('correo escrito: rechaza otro sitio y correos inválidos, y limita los códigos por correo y por conexión', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const sent = [];
  const instance = worker({ sendLoginCode: async (to) => { sent.push(to); return { status: 'sent', from: 'codigo@speakdent.cl' }; } });
  const cross = await emailPost(instance, DB, { correo: 'a@outlook.com' }, { 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(cross.headers.get('location'), '/');
  assert.equal(sent.length, 0);
  for (const bad of ['', 'sin-arroba', 'a@b.cl, c@d.cl']) assert.equal((await emailPost(instance, DB, { correo: bad })).headers.get('location'), '/?error=correo-invalido');
  assert.equal(sent.length, 0);
  const outcomes = [];
  for (let i = 0; i < 7; i++) outcomes.push((await emailPost(instance, DB, { correo: 'victima@outlook.com' }, { 'CF-Connecting-IP': '198.51.100.' + i })).headers.get('location'));
  assert.deepEqual(outcomes.slice(0, 5), Array(5).fill('/auth/codigo'));
  assert.deepEqual(outcomes.slice(5), Array(2).fill('/?error=demasiados'), 'desde 7 conexiones distintas, a un mismo correo solo llegan 5');
  assert.equal(sent.filter(x => x === 'victima@outlook.com').length, 5);
  const byIp = [];
  for (let i = 0; i <= sessionStore.LOGIN_LIMIT; i++) byIp.push((await emailPost(instance, DB, { correo: 'persona' + i + '@outlook.com' }, { 'CF-Connecting-IP': '203.0.113.50' })).headers.get('location'));
  assert.equal(byIp.at(-1), '/?error=demasiados', 'una sola conexión tampoco puede pedir códigos sin tope');
});

test('equipo compartido con correo: sesión del navegador, 2 horas, aviso de leer el código en el celular y salida sin pedir cerrar Google', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  const sent = [];
  const instance = worker({ sendLoginCode: async (to, code) => { sent.push(code); return { status: 'sent', from: 'codigo@speakdent.cl' }; } });
  const out = await emailPost(instance, DB, { correo: 'viaje@outlook.com', entrada: 'clinica', equipo: 'compartido' });
  const raw = out.headers.get('set-cookie');
  assert.match(raw, /sd_session=v2\.[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax(,|$)/, 'sin Max-Age: se borra al cerrar el navegador');
  assert.doesNotMatch(/sd_session=[^,]*/.exec(raw)[0], /Max-Age/);
  const token = /sd_session=(v2\.[^;]+)/.exec(raw)[1];
  const env2 = openEnv(DB);
  const html = await (await instance.fetch(new Request('https://example.test/auth/codigo', { headers: { Cookie: 'sd_session=' + token } }), env2, {})).text();
  assert.match(html, /lee el código en tu celular/);
  await instance.fetch(new Request('https://example.test/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: sent[0] }), headers: { Cookie: 'sd_session=' + token, ...same } }), env2, {});
  sessionStore.forgetCachedSessions();
  const row = await sessionStore.readSession(DB, token);
  assert.equal(row.shared, true);
  const bye = await instance.fetch(new Request('https://example.test/auth/salir', { headers: { Cookie: 'sd_session=' + token + '; sd_via=correo', 'Sec-Fetch-Site': 'same-origin' } }), env2, {});
  const byeHtml = await bye.text();
  assert.doesNotMatch(byeHtml, /accounts\.google\.com/, 'quien entró con correo no tiene una sesión de Google que cerrar');
  assert.match(bye.headers.get('set-cookie'), /sd_via=; .*Max-Age=0/);
});

test('2 h 30 sin uso: desde el celular la sesión sigue abierta; desde un computador pide entrar de nuevo', async () => {
  const DB = sqliteDb();
  const instance = worker();
  const agent = { iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
  const open = async userAgent => {
    sessionStore.forgetCachedSessions();
    const token = await sessionStore.createSession(DB, { email, name: '' }, Date.now() - 2.5 * 3_600_000);
    return instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: 'sd_session=' + token, 'User-Agent': userAgent } }), openEnv(DB), {});
  };
  assert.equal((await open(agent.iphone)).status, 200);
  assert.equal((await open(agent.windows)).status, 401);
});


// ---------- Llave de acceso (Face ID) solo en el teléfono ----------
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';

test('Face ID: con la llave activada, el teléfono entra sin código; computador y equipo compartido siempre lo piden', async () => {
  const cases = [
    { name: 'teléfono con llave', ua: PHONE_UA, cookie: 'gd_llave=1', shared: false, location: '/auth/llave', sends: 0 },
    { name: 'teléfono sin llave activada', ua: PHONE_UA, cookie: '', shared: false, location: '/auth/codigo', sends: 1 },
    { name: 'computador aunque tenga la cookie', ua: DESKTOP_UA, cookie: 'gd_llave=1', shared: false, location: '/auth/codigo', sends: 1 },
    { name: 'teléfono en equipo compartido', ua: PHONE_UA, cookie: 'gd_llave=1', shared: true, location: '/auth/codigo', sends: 1 },
  ];
  for (const c of cases) {
    sessionStore.forgetCachedSessions();
    const DB = sqliteDb();
    const sent = [];
    const instance = worker({ sendLoginCode: async (to, code) => { sent.push(code); return { status: 'sent', from: 'codigo@speakdent.cl' }; }, fetch: async (u) => { throw new Error('red inesperada: ' + u); } });
    const out = await emailPost(instance, DB, { correo: 'colega@outlook.com', entrada: 'personal', ...(c.shared ? { equipo: 'compartido' } : {}) }, { 'User-Agent': c.ua, ...(c.cookie ? { Cookie: c.cookie } : {}) });
    assert.equal(out.headers.get('location'), c.location, c.name);
    assert.equal(sent.length, c.sends, c.name + ': envíos del código');
    // Aun yendo a la pantalla de la llave, la sesión sigue pendiente: sin la llave no hay acceso.
    const token = /sd_session=(v2\.[^;]+)/.exec(out.headers.get('set-cookie'))[1];
    const api = await instance.fetch(new Request('https://example.test/api/clinical', { headers: { Cookie: 'sd_session=' + token, 'User-Agent': c.ua } }), openEnv(DB), {});
    assert.equal(api.status, 401, c.name + ': sin verificar no hay datos');
  }
});

test('Face ID: sin la marca en el navegador, basta con que la cuenta tenga una llave de ese tipo de teléfono', async () => {
  const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';
  const cases = [
    { name: 'iPhone sin marca', ua: PHONE_UA, cookie: '', location: '/auth/llave', sends: 0 },
    { name: 'iPhone que dijo «ahora no» pero tiene llave', ua: PHONE_UA, cookie: 'gd_llave=no', location: '/auth/llave', sends: 0 },
    { name: 'Android con llave solo de iPhone', ua: ANDROID_UA, cookie: '', location: '/auth/codigo', sends: 1 },
    { name: 'computador', ua: DESKTOP_UA, cookie: '', location: '/auth/codigo', sends: 1 },
    { name: 'equipo compartido', ua: PHONE_UA, cookie: '', location: '/auth/codigo', sends: 1, shared: true },
  ];
  for (const c of cases) {
    sessionStore.forgetCachedSessions();
    const DB = sqliteDb();
    DB.raw.exec(passkeyStore.PASSKEYS_DDL);
    await passkeyStore.savePasskey(DB, { id: 'k1', email: 'colega@outlook.com', publicKey: 'pk', counter: 0, label: 'iPhone' });
    const sent = [];
    const instance = worker({ sendLoginCode: async (to, code) => { sent.push(code); return { status: 'sent', from: 'codigo@speakdent.cl' }; } });
    const out = await emailPost(instance, DB, { correo: 'colega@outlook.com', entrada: 'personal', ...(c.shared ? { equipo: 'compartido' } : {}) }, { 'User-Agent': c.ua, ...(c.cookie ? { Cookie: c.cookie } : {}) });
    assert.equal(out.headers.get('location'), c.location, c.name);
    assert.equal(sent.length, c.sends, c.name);
  }
});

test('Face ID: con Google también omite el código solo en teléfono con llave', async () => {
  const googleFetch = async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) return Response.json({ access_token: 'tok' });
    if (u.includes('openidconnect')) return Response.json({ email, email_verified: true, name: 'Prueba' });
    throw new Error('red inesperada: ' + u);
  };
  for (const c of [{ ua: PHONE_UA, cookie: 'gd_llave=1', location: '/auth/llave', sends: 0 }, { ua: DESKTOP_UA, cookie: 'gd_llave=1', location: '/auth/codigo', sends: 1 }]) {
    sessionStore.forgetCachedSessions();
    const DB = sqliteDb();
    const sent = [];
    const instance = worker({ fetch: googleFetch, sendLoginCode: async (to, code) => { sent.push(code); return { status: 'sent', from: 'x@example.test' }; } });
    const callback = await instance.fetch(new Request('https://example.test/auth/google/callback?code=c&state=s', { headers: { Cookie: 'sd_oauth_state=s; ' + c.cookie, 'User-Agent': c.ua } }), { ...googleEnv, DB, DEVELOPER_EMAILS: email }, {});
    assert.equal(callback.headers.get('location'), c.location);
    assert.equal(sent.length, c.sends);
  }
});

test('Face ID: tras escribir el código en un teléfono se ofrece activarlo, salvo que ya esté activo o se haya dicho «ahora no»', async () => {
  for (const c of [
    { ua: PHONE_UA, cookie: '', location: '/auth/llave/activar' },
    { ua: PHONE_UA, cookie: 'gd_llave=no', location: '/' },
    { ua: PHONE_UA, cookie: 'gd_llave=1', location: '/' },
    { ua: DESKTOP_UA, cookie: '', location: '/' },
  ]) {
    sessionStore.forgetCachedSessions();
    const DB = sqliteDb();
    const instance = worker();
    const token = await sessionStore.createSession(DB, { email, name: '' }, Date.now(), false, true);
    await sessionStore.setLoginCode(DB, token, '123456');
    const out = await instance.fetch(new Request('https://example.test/auth/codigo', { method: 'POST', body: new URLSearchParams({ codigo: '123456' }), headers: { Cookie: 'sd_session=' + token + (c.cookie ? '; ' + c.cookie : ''), 'User-Agent': c.ua, ...same } }), { ...googleEnv, DB }, {});
    assert.equal(out.headers.get('location'), c.location, JSON.stringify(c));
  }
});

test('Face ID: cerrar sesión en todos los equipos retira las llaves y la marca del teléfono', async () => {
  sessionStore.forgetCachedSessions();
  const DB = sqliteDb();
  DB.raw.exec(passkeyStore.PASSKEYS_DDL);
  await passkeyStore.savePasskey(DB, { id: 'k1', email, publicKey: 'pk', counter: 0, label: 'iPhone' });
  await passkeyStore.savePasskey(DB, { id: 'k2', email: 'otro@example.test', publicKey: 'pk', counter: 0, label: 'iPhone' });
  const token = await sessionStore.createSession(DB, { email, name: '' }, Date.now(), false, false);
  const instance = worker();
  const out = await instance.fetch(new Request('https://example.test/auth/salir-todo', { method: 'POST', headers: { Cookie: 'sd_session=' + token + '; gd_llave=1', ...same } }), { ...googleEnv, DB }, {});
  assert.ok(out.status < 400);
  assert.equal(await passkeyStore.countPasskeys(DB, email), 0, 'sus llaves se borran');
  assert.equal(await passkeyStore.countPasskeys(DB, 'otro@example.test'), 1, 'las de otras cuentas no se tocan');
  assert.match(out.headers.get('set-cookie'), /gd_llave=;[^,]*Max-Age=0/);
});

test('Face ID: sin sesión, los pasos de la llave responden 401 (no abren nada) y las páginas vuelven a la portada', async () => {
  const instance = worker();
  const post = await instance.fetch(new Request('https://example.test/auth/llave/opciones', { method: 'POST', headers: { ...same } }), { ...googleEnv, DB: sqliteDb() }, {});
  assert.equal(post.status, 401);
  const page = await instance.fetch(new Request('https://example.test/auth/llave'), { ...googleEnv, DB: sqliteDb() }, {});
  assert.equal(page.headers.get('location'), '/');
});

test("una concesión de diagnóstico nunca se deriva a herramientas clínicas, ni al renovar",async()=>{
  const server=worker(),scope="niza:diagnostics:read";
  const req=()=>new Request("https://example.test/mcp",{method:"POST",body:JSON.stringify({id:1,jsonrpc:"2.0",method:"tools/list"})});
  const send=(scopes,only=true)=>server.mcp(req(),{...env,DEVELOPER_EMAILS:email},{props:only?{diagnosticOwner:ownerId}:{ownerId},auth:{scope:scopes}});
  const list=await (await send([scope,"offline_access"])).json();
  assert.deepEqual(list.result.tools.map(t=>t.name),["read_niza_diagnostics"]);
  for(const res of [await send([]),await send([scope,"dental:access"]),await send([scope],false),await send(["offline_access"],false),await send([scope,"niza:diagnostics:detail"]),await send(["dental:access","niza:diagnostics:detail"],false)])assert.notEqual(res.status,200);
  assert.equal(server.count(),0);
});

test("el recurso de Niza anuncia solo diagnóstico y permite volver al consentimiento tras el inicio de sesión",async()=>{
  const server=worker();
  const origin="https://speakdent.cl",issuer=origin+"/niza-oauth";
  const get=path=>server.fetch(new Request(origin+path),env,{});
  const meta=await (await get("/.well-known/oauth-protected-resource/niza-mcp")).json();
  assert.equal(meta.resource,origin+"/niza-mcp");
  assert.deepEqual(meta.scopes_supported,["niza:diagnostics:read","niza:diagnostics:detail"]);
  assert.deepEqual(meta.authorization_servers,[issuer]);
  const auth=await (await get("/.well-known/oauth-authorization-server/niza-oauth")).json();
  assert.equal(auth.issuer,issuer);
  assert.equal(auth.authorization_endpoint,issuer+"/authorize");
  assert.equal(auth.registration_endpoint,issuer+"/register");
  assert.deepEqual(auth.scopes_supported,["niza:diagnostics:read","niza:diagnostics:detail","offline_access"]);
  const unauthorized=await get("/niza-mcp");
  assert.equal(unauthorized.status,401);
  assert.match(unauthorized.headers.get("www-authenticate"),/niza:diagnostics:read/);
  assert.doesNotMatch(unauthorized.headers.get("www-authenticate"),/dental:access/);
  assert.match(await (await get("/niza-oauth/authorize?client_id=synthetic")).text(),/niza-oauth%2Fauthorize/);
  assert.equal(server.count(),0);
});

for(const detailed of [false,true])test("OAuth de Niza registra el cliente, obtiene consentimiento y renueva la lectura técnica"+(detailed?" detallada":""),async()=>{
  const server=worker(),store=new Map();
  const settings={...googleEnv,DEVELOPER_EMAILS:email,OAUTH_KV:{
    get:async(k,o)=>o?.type==="json"||o==="json"?JSON.parse(store.get(k)??"null"):store.get(k)??null,
    put:async(k,v)=>{store.set(k,v)},delete:async k=>{store.delete(k)},
    list:async({prefix})=>({keys:[...store.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})
  }};
  const send=(url,init)=>server.fetch(new Request(url,init),settings,{waitUntil(){}});
  const origin="https://speakdent.cl",resource=origin+"/niza-mcp",scope="niza:diagnostics:read"+(detailed?" niza:diagnostics:detail":"");
  const redirect_uri="https://example.org/callback";
  const auth=await (await send(origin+"/.well-known/oauth-authorization-server/niza-oauth")).json();
  const registered=await send(auth.registration_endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({client_name:"Niza Test",redirect_uris:[redirect_uri],token_endpoint_auth_method:"none",grant_types:["authorization_code","refresh_token"],scope})});
  assert.equal(registered.status,201);
  const {client_id}=await registered.json();
  const code_verifier="x".repeat(48);
  const code_challenge=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code_verifier))).toString("base64url");
  const params=new URLSearchParams({client_id,redirect_uri,resource,response_type:"code",scope,code_challenge,code_challenge_method:"S256",state:"synthetic"});
  const url=auth.authorization_endpoint+"?"+params;
  const session=await sessionCookie(email);
  for(const wrong of [{scope:"dental:access"},{scope:scope+" dental:access"},{resource:origin+"/mcp"}]){
    const rejected=await send(auth.authorization_endpoint+"?"+new URLSearchParams({...Object.fromEntries(params),...wrong}),{headers:{Cookie:session}});
    assert.notEqual(rejected.status,200);
    assert.doesNotMatch(await rejected.text(),/name="handle"/);
  }
  const consent=await send(url,{headers:{Cookie:session}});
  assert.equal(consent.status,200);
  const html=await consent.text();
  assert.doesNotMatch(html,/dental:access/);
  const handle=html.match(/name="handle" value="([^"]+)"/)[1];
  const Cookie=[session,...consent.headers.getSetCookie().map(c=>c.split(";")[0])].join("; ");
  const approved=await send(url,{method:"POST",headers:{Cookie,Origin:origin},body:new URLSearchParams([["decision","approve"],["handle",handle],...scope.split(" ").map(s=>["scope",s])])});
  assert.equal(approved.status,302);
  const code=new URL(approved.headers.get("location")).searchParams.get("code");
  assert.ok(code);
  const token=async fields=>{
    const response=await send(auth.token_endpoint,{method:"POST",body:new URLSearchParams({client_id,resource,...fields})});
    assert.equal(response.status,200);
    const grant=await response.json();
    assert.equal(grant.scope,scope);
    assert.ok(grant.access_token && grant.refresh_token);
    return grant;
  };
  const first=await token({grant_type:"authorization_code",code,redirect_uri,code_verifier});
  const next=await token({grant_type:"refresh_token",refresh_token:first.refresh_token});
  const {readDiagnostics}=await import("../scripts/niza-read-diagnostics.mjs");
  settings.DB={prepare:()=>({bind:()=>({all:async()=>({results:[]})})})};
  if(detailed){
    const rpc=await send(resource,{method:"POST",headers:{Authorization:"Bearer "+next.access_token,"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
    assert.equal(rpc.status,200);
    assert.deepEqual((await rpc.json()).result.tools.map(t=>t.name),["read_niza_diagnostics","read_niza_diagnostic_detail"]);
    const {readDiagnostics}=await import("../scripts/niza-read-diagnostics.mjs");
    assert.deepEqual((await readDiagnostics(next.access_token,send)).failures,[]);
  }else{
    const report=await readDiagnostics(next.access_token,send);
    assert.deepEqual(report.failures,[]);
  }
  // Prueba la llamada nueva a través del recurso autenticado, no solo del catálogo.
  const detail=await send(resource,{method:"POST",headers:{Authorization:"Bearer "+next.access_token,"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"read_niza_diagnostic_detail",arguments:{}}})});
  const payload=await detail.json();
  if(detailed)assert.deepEqual(payload.result.structuredContent.journeys,[]);
  else assert.equal(payload.error.code,-32601);
  settings.DEVELOPER_EMAILS="";
  await assert.rejects(readDiagnostics(next.access_token,send),/403/);
  assert.equal(server.count(),0);
});
