import test from 'node:test';
import assert from 'node:assert/strict';
import { createHalfDuplex, HALF_DUPLEX_HOLD_MS, HALF_DUPLEX_MAX_MUTE_MS } from '../lib/live-half-duplex.ts';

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
