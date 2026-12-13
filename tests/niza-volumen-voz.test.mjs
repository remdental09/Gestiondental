import test from 'node:test';
import assert from 'node:assert/strict';
import { bindVoiceOutput, changeVoiceVolume, resetVoiceVolumeForTests, voiceVolume, VOICE_VOLUME_TOOL } from '../lib/live-voice-volume.ts';
import { formatLiveMinutes, formatLiveRemaining, liveCreditStatus } from '../lib/live-credit.ts';
import { inEngine } from '../lib/niza-engines.ts';

function fakeContext({ running = true } = {}) {
  const made = [];
  const factory = () => {
    const ctx = {
      state: running ? 'running' : 'suspended', destination: {}, closed: false,
      resume: async () => {}, close: async () => { ctx.closed = true; ctx.state = 'closed'; },
      createGain: () => (ctx.gain = { gain: { value: 1 }, connect: () => {}, disconnect: () => {} }),
      createMediaStreamSource: stream => (ctx.source = { stream, connect: () => {}, disconnect: () => {} }),
    };
    made.push(ctx);
    return ctx;
  };
  return { made, factory };
}

test('«más fuerte» sube la voz de Niza por pasos y silencia el <audio> para no sonar doble', async () => {
  const { made, factory } = fakeContext();
  resetVoiceVolumeForTests(factory);
  const audio = { muted: false, srcObject: null }, voz = {};
  bindVoiceOutput(audio, voz);
  let result = await changeVoiceVolume('up');
  assert.equal(result.percent, 150);
  assert.equal(made.length, 1);
  assert.equal(made[0].gain.gain.value, 1.5);
  assert.equal(audio.muted, true);
  result = await changeVoiceVolume('set', 300);
  assert.equal(made[0].gain.gain.value, 3);
  result = await changeVoiceVolume('up');
  assert.equal(result.atEdge, 'max');
  result = await changeVoiceVolume('reset');
  assert.equal(result.percent, 100);
  assert.equal(audio.muted, false, 'al 100 % vuelve el <audio> directo');
  assert.equal(made[0].closed, true);
  resetVoiceVolumeForTests();
});

test('si el teléfono no deja sonar Web Audio, queda como estaba y lo dice', async () => {
  const { factory } = fakeContext({ running: false });
  resetVoiceVolumeForTests(factory);
  const audio = { muted: false, srcObject: null };
  bindVoiceOutput(audio, {});
  const result = await changeVoiceVolume('up');
  assert.equal(result.done, false);
  assert.equal(voiceVolume(), 100);
  assert.equal(audio.muted, false, 'nunca queda muda');
  resetVoiceVolumeForTests();
});

test('una conversación nueva conserva el volumen elegido y un <audio> nuevo queda en silencio', async () => {
  const { made, factory } = fakeContext();
  resetVoiceVolumeForTests(factory);
  bindVoiceOutput({ muted: false }, {});
  await changeVoiceVolume('down');
  assert.equal(made[0].gain.gain.value, 0.75);
  bindVoiceOutput(null, null);
  assert.equal(made[0].closed, true, 'al colgar se suelta');
  const audio = { muted: false };
  const voz = {};
  bindVoiceOutput(audio, voz);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(made.length, 2);
  assert.equal(made[1].source.stream, voz);
  assert.equal(audio.muted, true);
  resetVoiceVolumeForTests();
});

test('voice_volume está en el motor directo', () => {
  assert.equal(VOICE_VOLUME_TOOL.name, 'voice_volume');
  assert.ok(inEngine('voice_volume', 'directo'));
});

test('barra de minutos: usados + quedan suman el tope', () => {
  const status = liveCreditStatus(200, 90 * 60 + 30);
  assert.equal(formatLiveMinutes(status.usedSeconds), '90 min');
  assert.equal(formatLiveRemaining(status.remainingSeconds), '110 min');
  assert.equal(formatLiveRemaining(liveCreditStatus(200, 90 * 60).remainingSeconds), '110 min');
  assert.equal(formatLiveRemaining(4 * 60 + 10), '4 min 10 s');
});
