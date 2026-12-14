import test from 'node:test';
import assert from 'node:assert/strict';
import { micLevelText, micLevelVerdict, micName, MIC_SILENT_WARN_MS, rms } from '../lib/live-mic-level.ts';

test('micrófono mudo desde el inicio se avisa tras el plazo, no antes', () => {
  assert.equal(micLevelVerdict(0, 1000, 1000 + MIC_SILENT_WARN_MS - 1), 'quiet');
  assert.equal(micLevelVerdict(0, 1000, 1000 + MIC_SILENT_WARN_MS), 'silent');
});

test('con sonido reciente cuenta como sonido; si se apaga después, vuelve el aviso', () => {
  assert.equal(micLevelVerdict(5000, 0, 6000), 'sound');
  assert.equal(micLevelVerdict(5000, 0, 5000 + MIC_SILENT_WARN_MS), 'silent');
});

test('rms y nombre del micrófono', () => {
  assert.equal(rms([0, 0, 0]), 0);
  assert.ok(Math.abs(rms([0.5, -0.5]) - 0.5) < 1e-9);
  assert.equal(micName('Micrófono (Realtek Audio) (0bda:0299)'), 'Micrófono (Realtek Audio)');
  assert.equal(micName(''), 'micrófono predeterminado');
  assert.match(micLevelText('silent', 'Headset'), /No llega sonido de «Headset»/);
  assert.equal(micLevelText('sound', 'Headset'), 'Micrófono: Headset');
});
