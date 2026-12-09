import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatLiveUsd, liveCreditStatus, normalizeLiveCredit } from '../lib/live-credit.ts';

test('el monto de créditos acepta coma decimal y símbolos, y 0 o texto inválido quitan el tope', () => {
  assert.equal(normalizeLiveCredit('10,5'), 10.5);
  assert.equal(normalizeLiveCredit('US$ 20'), 20);
  assert.equal(normalizeLiveCredit(0), 0);
  assert.equal(normalizeLiveCredit('abc'), 0);
  assert.equal(normalizeLiveCredit(-3), 0);
  assert.equal(normalizeLiveCredit(99999), 10000);
});

test('la barra cambia de color al 80 % y al agotarse, y calcula los minutos que quedan', () => {
  const ok = liveCreditStatus(10, 2.5);
  assert.equal(ok.level, 'ok');
  assert.equal(ok.percent, 25);
  assert.equal(ok.remainingUsd, 7.5);
  assert.equal(ok.minutesLeft, 150, 'US$7,50 a US$0,05 por minuto activo');
  assert.equal(liveCreditStatus(10, 8).level, 'atencion');
  const out = liveCreditStatus(10, 12);
  assert.equal(out.level, 'agotado');
  assert.equal(out.percent, 100);
  assert.equal(out.remainingUsd, 0);
  assert.equal(liveCreditStatus(0, 3).level, 'sin-tope');
});

test('los montos se muestran con dos decimales y no con seis', () => {
  assert.equal(formatLiveUsd(1.234567).replace(/\s/g, ' '), 'US$1,23');
  assert.match(formatLiveUsd(0.0042), /0,0042/);
  assert.match(formatLiveUsd(0), /0,00/);
});

test('el panel muestra la barra en Configuración y en la tarjeta flotante, y la ruta guarda el tope por espacio', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /data-testid="gpt-live-credit"/);
  assert.match(panel, /role="progressbar"/);
  assert.match(panel, /floating \? <><h2[^]*?\{creditBar\}/);
  assert.doesNotMatch(panel, /maximumFractionDigits: 6/);
  const route = readFileSync(new URL('../app/api/live/usage/route.ts', import.meta.url), 'utf8');
  assert.match(route, /export async function PUT/);
  assert.match(route, /managesSpace\(user\)\) return json\(\{ error: "Solo quien administra/);
  assert.match(route, /owner_prefs[^"]*owner_id = \?/);
});

test('el botón flotante de Niza es color nácar y se distingue del morado de Ayuda', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const start = panel.match(/<button(?:(?!<button)[^])*?data-testid="gpt-live-floating-start"/)?.[0] ?? '';
  assert.match(start, /from-\[#fbf7f2\]/);
  assert.match(start, /text-\[#473a6d\]/);
  assert.doesNotMatch(start, /bg-\[#473a6d\]|bg-\[#594775\]/);
  const help = readFileSync(new URL('../components/help-panel.tsx', import.meta.url), 'utf8');
  assert.match(help, /bg-\[#594775\][^"]*" data-testid="help-open"/);
});
