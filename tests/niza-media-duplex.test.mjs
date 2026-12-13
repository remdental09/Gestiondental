import test from 'node:test';
import assert from 'node:assert/strict';
import { createHalfDuplex, HALF_DUPLEX_HOLD_MS, HALF_DUPLEX_MAX_MUTE_MS, HALF_DUPLEX_STALE_MS } from '../lib/live-half-duplex.ts';

const setup = () => { const calls = []; const duplex = createHalfDuplex(enabled => calls.push(enabled)); return { calls, duplex }; };

test('silencia el micrófono mientras Niza habla y lo reabre tras una pausa corta', () => {
  const { calls, duplex } = setup();
  duplex.update(true, 1000);
  assert.deepEqual(calls, [false]);
  duplex.update(false, 1100); duplex.update(true, 1200); duplex.update(false, 1300);
  assert.deepEqual(calls, [false], 'una pausa breve entre palabras no lo reabre');
  duplex.update(false, 1200 + HALF_DUPLEX_HOLD_MS - 1);
  assert.equal(duplex.muted(), true);
  duplex.update(false, 1200 + HALF_DUPLEX_HOLD_MS);
  assert.deepEqual(calls, [false, true]);
});

test('seguro: si «habla» no termina nunca, el micrófono se reabre', () => {
  const { calls, duplex } = setup();
  duplex.update(true, 0);
  duplex.update(true, HALF_DUPLEX_MAX_MUTE_MS + 1);
  assert.deepEqual(calls, [false, true]);
});

test('al colgar vuelve a abrirse y deja de vigilar; apply reaplica el estado a una pista nueva', () => {
  const { calls, duplex } = setup();
  duplex.update(true, 0);
  duplex.apply();
  assert.deepEqual(calls, [false, false]);
  duplex.stop();
  assert.deepEqual(calls, [false, false, true]);
  duplex.update(true, 5000);
  assert.equal(calls.length, 3);
});

test('si el medidor deja de avisar (app en segundo plano), el micrófono se reabre solo', () => {
  const calls = [], pending = new Map(); let next = 0;
  const duplex = createHalfDuplex(enabled => calls.push(enabled), () => 0, { set: (fn, ms) => { const id = ++next; pending.set(id, { fn: () => { pending.delete(id); fn(); }, ms }); return id; }, clear: id => pending.delete(id) });
  duplex.update(true, 0);
  assert.deepEqual(calls, [false]);
  assert.equal(pending.size, 1);
  assert.equal([...pending.values()][0].ms, HALF_DUPLEX_STALE_MS);
  duplex.update(true, 40);
  assert.equal(pending.size, 1, 'cada aviso reinicia el seguro');
  [...pending.values()][0].fn();
  assert.deepEqual(calls, [false, true]);
  assert.equal(duplex.muted(), false);
  duplex.update(true, 5000);
  assert.deepEqual(calls, [false, true, false], 'si vuelve a hablar, se silencia otra vez');
  duplex.stop();
  assert.equal(pending.size, 0);
});
