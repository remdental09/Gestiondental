import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatLiveMinutes, formatLiveUsd, liveCreditExhaustedMessage, liveCreditStatus, livePeriodStart, normalizeLiveMinutes, normalizeLivePeriod } from '../lib/live-credit.ts';

test('Niza tiene 60 minutos al mes por defecto; el tope acepta enteros y rechaza valores inválidos', () => {
  assert.equal(normalizeLiveMinutes(undefined), 60);
  assert.equal(normalizeLiveMinutes(''), 60);
  assert.equal(normalizeLiveMinutes('45'), 45);
  assert.equal(normalizeLiveMinutes(0), 60);
  assert.equal(normalizeLiveMinutes('abc'), 60);
  assert.equal(normalizeLiveMinutes(99999), 6000);
  assert.equal(normalizeLivePeriod(undefined), 'mes');
  assert.equal(normalizeLivePeriod('dia'), 'dia');
  assert.equal(normalizeLivePeriod('semana'), 'mes');
});

test('el periodo mensual cuenta desde el día 1 (hora de Chile), el diario desde hoy y por conversación no suma lo anterior', () => {
  assert.equal(livePeriodStart('mes', '2026-12-09'), '2026-12-01');
  assert.equal(livePeriodStart('dia', '2026-12-09'), '2026-12-09');
  assert.equal(livePeriodStart('conversacion', '2026-12-09'), null);
});

test('la barra cuenta minutos: verde, ámbar desde 80 % y agotada a los 30 minutos', () => {
  const ok = liveCreditStatus(30, 12 * 60);
  assert.equal(ok.level, 'ok');
  assert.equal(ok.percent, 40);
  assert.equal(ok.remainingSeconds, 18 * 60);
  assert.equal(liveCreditStatus(30, 25 * 60).level, 'atencion');
  const out = liveCreditStatus(30, 30 * 60);
  assert.equal(out.level, 'agotado');
  assert.equal(out.remainingSeconds, 0);
  assert.equal(liveCreditStatus(30, 40 * 60).percent, 100);
});

test('los minutos y montos se muestran legibles', () => {
  assert.equal(formatLiveMinutes(18 * 60), '18 min');
  assert.equal(formatLiveMinutes(90), '1 min 30 s');
  assert.equal(formatLiveMinutes(45), '45 s');
  assert.match(liveCreditExhaustedMessage(30, 'mes'), /30 minutos de conversación al mes\. Se renueva el próximo mes\./);
  assert.equal(formatLiveUsd(1.234567).replace(/\s/g, ' '), 'US$1,23');
});

test('el servidor no abre una sesión sin minutos y el panel corta a Niza al agotarse', () => {
  const session = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  const guard = session.indexOf('credit.remainingSeconds <= 0');
  assert.ok(guard > 0 && guard < session.indexOf('https://api.openai.com/v1/live/sessions"'), 'revisa el crédito antes de pedir la sesión a OpenAI');
  assert.match(session, /, 429\)/);
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /if \(left <= 0\) \{[^]*?liveCreditExhaustedMessage[^]*?finishRef\.current\(\)/);
  assert.match(panel, /if \(data\.credit\) startCreditTimer\(data\.credit\)/);
  assert.match(panel, /data-testid="gpt-live-credit"/);
  assert.match(panel, /floating \? <><h2[^]*?\{creditBar\}/);
  // La barra de minutos se carga al abrir la pantalla del micrófono, no solo al iniciar la sesión.
  assert.match(panel, /if \(floating && launcher && !sessionOpenRef\.current\) void refreshSummary\(true\)/);
  const usage = readFileSync(new URL('../app/api/live/usage/route.ts', import.meta.url), 'utf8');
  assert.match(usage, /export async function PUT[^]*?if \(!isDeveloper\(user\.email\)\) return json\(\{ error: "Solo el desarrollador/);
  assert.match(usage, /if \(developerView && !isDeveloper\(user\.email\)\) return json[^]*?403/);
  assert.match(usage, /canEditCredit: developerView/);
  assert.doesNotMatch(panel, /gpt-live-credit-input|canEditCredit/);
  const developer = readFileSync(new URL('../components/niza-developer-panel.tsx', import.meta.url), 'utf8');
  assert.match(developer, /NizaAllocationPanel/);
  assert.match(developer, /<NizaAllocationPanel\s*\/>/);
  const db = readFileSync(new URL('../app/live-credit-db.ts', import.meta.url), 'utf8');
  assert.match(db, /SUM\(billable_seconds\)[^"]*owner_id = \? AND day >= \?/);
});

test('el botón flotante de Niza es color nácar y se distingue del morado de Ayuda', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const start = panel.match(/<button(?:(?!<button)[^])*?data-testid="gpt-live-floating-start"/)?.[0] ?? '';
  assert.match(start, /from-\[#fbf7f2\]/);
  assert.doesNotMatch(start, /bg-\[#473a6d\]|bg-\[#594775\]/);
  const help = readFileSync(new URL('../components/help-panel.tsx', import.meta.url), 'utf8');
  assert.match(help, /bg-\[#594775\][^"]*" data-testid="help-open"/);
});

test('los minutos se cuentan desde que se activó el crédito, sin descontar sesiones anteriores', () => {
  const db = readFileSync(new URL('../app/live-credit-db.ts', import.meta.url), 'utf8');
  assert.match(db, /INSERT OR IGNORE INTO owner_prefs[^]*?LIVE_SINCE_PREF_KEY, now\.toISOString\(\)/);
  assert.match(db, /AND created_at >= \?"\)\s*\.bind\(ownerId, since, countFrom\)/);
});

test('el tope lo fija el desarrollador para todas las cuentas; el inicio de conteo es de cada usuario', () => {
  const db = readFileSync(new URL('../app/live-credit-db.ts', import.meta.url), 'utf8');
  assert.match(db, /bind\(LIVE_GLOBAL_OWNER, LIVE_MINUTES_PREF_KEY/);
  assert.match(db, /bind\(LIVE_GLOBAL_OWNER, LIVE_PERIOD_PREF_KEY/);
  assert.match(db, /export async function saveLiveCredit\(minutes/);
});
