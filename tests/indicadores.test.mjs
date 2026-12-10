import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COINBASE_URL, ER_API_URL, KRAKEN_URL, parseCoinbase, parseErApi, parseKraken, parseSiiUf, siiUfUrl,
  BINANCE_URL, COINGECKO_URL, FINDIC_DOLAR_URL, FINDIC_UF_URL, MINDICADOR_URL,
  chileTime, fetchIndicadores, isItemStale, readAt, formatBtc, formatDolar, formatUf, indicadoresVisible, isStale, mergeIndicadores,
  parseBinance, parseCoinGecko, parseFindic, parseMindicador,
} from '../lib/indicadores.ts';

const MINDICADOR = { version: '1.7.0', uf: { codigo: 'uf', valor: 39643.59, fecha: '2026-12-09T03:00:00.000Z' }, dolar: { codigo: 'dolar', valor: 948.12, fecha: '2026-12-09T03:00:00.000Z' } };
const GECKO = { bitcoin: { usd: 97215.4, last_updated_at: 1765310000 } };

test('lee mindicador, findic, CoinGecko y Binance', () => {
  assert.deepEqual(parseMindicador(MINDICADOR), { uf: { valor: 39643.59, fecha: '2026-12-09T03:00:00.000Z' }, dolar: { valor: 948.12, fecha: '2026-12-09T03:00:00.000Z' } });
  assert.deepEqual(parseMindicador({ uf: { valor: 'x' } }), { uf: null, dolar: null });
  assert.deepEqual(parseMindicador(null), { uf: null, dolar: null });
  assert.equal(parseFindic({ serie: [{ fecha: '2026-12-08', valor: 1 }, { fecha: '2026-12-09', valor: 2 }] }).valor, 2);
  assert.equal(parseFindic({ serie: 'no' }), null);
  assert.equal(parseCoinGecko(GECKO).valor, 97215.4);
  assert.equal(parseCoinGecko({ bitcoin: { usd: -1 } }), null);
  assert.equal(parseBinance({ symbol: 'BTCUSDT', price: '97000.50' }).valor, 97000.5);
  assert.equal(parseBinance({ symbol: 'ETHUSDT', price: '3000' }), null);
});

test('usa el respaldo cuando la fuente principal falla y no cae entera por una fuente', async () => {
  const calls = [];
  const only = (answers) => async (url) => { calls.push(url); if (url in answers) return answers[url]; throw new Error('caída'); };
  const now = new Date('2026-12-09T20:00:00Z');

  const ok = await fetchIndicadores(only({ [MINDICADOR_URL]: MINDICADOR, [COINGECKO_URL]: GECKO }), now);
  assert.equal(ok.uf.valor, 39643.59); assert.equal(ok.btc.valor, 97215.4);
  assert.deepEqual(ok.fuentes, ['mindicador.cl', 'CoinGecko']);
  assert.ok(ok.errores.some(line => line.startsWith('Coinbase')), 'registra qué fuente falló');

  const backup = await fetchIndicadores(only({ [FINDIC_UF_URL]: { serie: [{ fecha: '2026-12-09', valor: 39600 }] }, [FINDIC_DOLAR_URL]: { serie: [{ fecha: '2026-12-09', valor: 950 }] }, [BINANCE_URL]: { symbol: 'BTCUSDT', price: '96000' } }), now);
  assert.equal(backup.uf.valor, 39600); assert.equal(backup.dolar.valor, 950); assert.equal(backup.btc.valor, 96000);
  assert.deepEqual(backup.fuentes, ['findic.cl', 'Binance']);

  const partial = await fetchIndicadores(only({ [COINGECKO_URL]: GECKO }), now);
  assert.equal(partial.uf, null); assert.equal(partial.btc.valor, 97215.4);
});

test('si todo falla se conserva la última lectura buena con su hora (se verá atenuada)', () => {
  const before = { uf: { valor: 1, fecha: null }, dolar: { valor: 2, fecha: null }, btc: { valor: 3, fecha: null }, consultado: '2026-12-09T19:00:00.000Z', fuentes: ['mindicador.cl'] };
  const empty = { uf: null, dolar: null, btc: null, consultado: '2026-12-09T20:00:00.000Z', fuentes: [] };
  assert.equal(mergeIndicadores(before, empty), before);
  const onlyBtc = mergeIndicadores(before, { ...empty, btc: { valor: 4, fecha: null }, fuentes: ['CoinGecko'] });
  assert.equal(onlyBtc.uf.valor, 1); assert.equal(onlyBtc.btc.valor, 4); assert.equal(onlyBtc.consultado, empty.consultado);
  assert.equal(isStale(before, Date.parse('2026-12-09T19:10:00Z')), false);
  assert.equal(isStale(before, Date.parse('2026-12-09T19:30:00Z')), true);
});

test('formato chileno y hora de Chile', () => {
  assert.equal(formatUf(39643.59), '$39.644');
  assert.equal(formatDolar(948.12), '$948');
  assert.equal(formatBtc(97215.4), 'US$97.215');
  assert.equal(chileTime('2026-12-09T20:05:00Z'), '17:05');
  assert.equal(indicadoresVisible(null), true);
  assert.equal(indicadoresVisible('no'), false);
});

test('el endpoint exige sesión, cachea y no envía datos del espacio a las fuentes', () => {
  const route = readFileSync(new URL('../app/api/indicadores/route.ts', import.meta.url), 'utf8');
  assert.match(route, /getChatGPTUser/);
  assert.match(route, /SERVER_TTL_MS/);
  assert.doesNotMatch(route, /user\.(email|userId)[^;]*fetch|getDb|patients/);
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /<IndicadoresTicker\/>/);
  assert.match(page, /<IndicadoresSetting\/>/);
  const ticker = readFileSync(new URL('../components/indicadores-ticker.tsx', import.meta.url), 'utf8');
  assert.match(ticker, /print:hidden/);
});

test('cada indicador conserva su propia hora: el que dejó de actualizarse se atenúa aunque otro siga al día', async () => {
  const day1 = await fetchIndicadores(async (url) => (url === MINDICADOR_URL ? MINDICADOR : url === COINGECKO_URL ? GECKO : Promise.reject(new Error('x'))), new Date('2026-12-09T10:00:00Z'));
  assert.equal(day1.uf.leido, '2026-12-09T10:00:00.000Z');
  const onlyBtc = await fetchIndicadores(async (url) => (url === COINGECKO_URL ? GECKO : Promise.reject(new Error('x'))), new Date('2026-12-09T12:00:00Z'));
  const merged = mergeIndicadores(day1, onlyBtc);
  const now = Date.parse('2026-12-09T12:01:00Z');
  assert.equal(merged.consultado, '2026-12-09T12:00:00.000Z');
  assert.equal(isItemStale(merged.uf, merged, now), true, 'la UF retenida queda atenuada');
  assert.equal(isItemStale(merged.btc, merged, now), false);
  assert.equal(readAt(merged.uf, merged), '2026-12-09T10:00:00.000Z');
  assert.equal(readAt({ valor: 1, fecha: null }, { consultado: 'C' }), 'C', 'copias antiguas sin hora propia');
});

test('el navegador une respuestas parciales con lo que ya tenía', () => {
  const ticker = readFileSync(new URL('../components/indicadores-ticker.tsx', import.meta.url), 'utf8');
  assert.match(ticker, /mergeIndicadores\(previous, next\)/);
});

test('respaldos nuevos: Coinbase, open.er-api, Kraken y la tabla del SII', async () => {
  const coinbase = { data: { currency: 'BTC', rates: { USD: '97000.00', CLP: '92150000.0' } } };
  assert.deepEqual(parseCoinbase(coinbase), { btc: { valor: 97000, fecha: null }, dolar: { valor: 950, fecha: null } });
  assert.equal(parseErApi({ result: 'success', rates: { CLP: 951.2 }, time_last_update_unix: 1765238400 }).valor, 951.2);
  assert.equal(parseErApi({ result: 'error' }), null);
  assert.equal(parseKraken({ error: [], result: { XXBTZUSD: { c: ['96500.1', '0.1'] } } }).valor, 96500.1);
  const now = new Date('2026-12-09T15:00:00Z');
  assert.equal(siiUfUrl(now), 'https://www.sii.cl/valores_y_fechas/uf/uf2026.htm');
  const html = '<div id="mes_noviembre"><table><tr><th><strong>9</strong></th><td>41.000,00</td></tr></table></div>'
    + '<div class="meses" id="mes_diciembre"><h2>Diciembre</h2><table><tbody><tr><th style="x"><strong>1</strong></th><td style="text-align:right">41.446,78</td>'
    + '<th><strong> 9 </strong></th><td> 41.501,23 </td></tr></tbody></table></div><div id="mes_enero"></div>';
  assert.equal(parseSiiUf(html, now).valor, 41501.23);
  assert.equal(parseSiiUf('<html>nada</html>', now), null);

  const answers = { [COINBASE_URL]: coinbase, [ER_API_URL]: { result: 'success', rates: { CLP: 951 } }, [siiUfUrl(now)]: html };
  const all = await fetchIndicadores(async (url) => { if (url in answers) return answers[url]; throw new Error('HTTP 403'); }, now);
  assert.equal(all.uf.valor, 41501.23); assert.equal(all.dolar.valor, 951); assert.equal(all.btc.valor, 97000);
  assert.deepEqual(all.fuentes, ['SII', 'open.er-api.com', 'Coinbase']);
  assert.ok(all.errores.includes('mindicador.cl: HTTP 403'));
  void KRAKEN_URL;
});

test('el indicador nunca desaparece sin explicación y el personal también puede leerlo', () => {
  const ticker = readFileSync(new URL('../components/indicadores-ticker.tsx', import.meta.url), 'utf8');
  assert.match(ticker, /data-estado="sin-datos"/);
  const policy = readFileSync(new URL('../lib/role-policy.ts', import.meta.url), 'utf8');
  assert.equal(policy.match(/"\/api\/indicadores"/g).length, 2);
});
