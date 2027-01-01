import test from 'node:test';
import assert from 'node:assert/strict';
import { setMicEchoCancellation, acquireMicStream, ensureMicPermission, MIC_GUIDED_WARM_MS, MIC_KEEP_WARM_MS, micPermissionState, releaseMicHold, releaseMicStream, resetMicStreamForTests } from '../lib/mic-stream.ts';

class Track {
  constructor(source) { this.source = source; this.enabled = true; this.readyState = 'live'; source.live.add(this); }
  stop() { this.readyState = 'ended'; this.source.live.delete(this); }
}
class Stream {
  constructor(source, tracks) { this.source = source; this.tracks = tracks ?? [new Track(source)]; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks; }
  clone() { return new Stream(this.source, this.tracks.map(track => { const copy = new Track(this.source); copy.enabled = track.enabled; return copy; })); }
}

async function environment(callback, { permission } = {}) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const calls = { getUserMedia: 0, sources: [], constraints: [] };
  const value = { mediaDevices: { getUserMedia: async constraints => { calls.getUserMedia++; calls.constraints.push(constraints.audio); const source = { live: new Set() }; calls.sources.push(source); return new Stream(source); } } };
  if (permission) value.permissions = { query: async ({ name }) => { assert.equal(name, 'microphone'); return { state: permission }; } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value });
  resetMicStreamForTests();
  try { await callback(calls); }
  finally { resetMicStreamForTests(); Object.defineProperty(globalThis, 'navigator', original); }
}

test('Niza y el dictado reutilizan el mismo permiso: un solo getUserMedia por carga', async t => environment(async calls => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const niza = await acquireMicStream();
  releaseMicStream(niza);
  const dictado = await acquireMicStream();
  const formulario = await acquireMicStream();
  assert.equal(calls.getUserMedia, 1);
  assert.equal(dictado.getAudioTracks()[0].enabled, true);
  assert.equal(niza.getAudioTracks()[0].readyState, 'ended');
  releaseMicStream(dictado); releaseMicStream(formulario);
  t.mock.timers.reset();
}));

test('la reserva queda silenciada y se apaga sola después del plazo', async t => environment(async calls => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stream = await acquireMicStream();
  const source = calls.sources[0];
  releaseMicStream(stream);
  assert.equal(source.live.size, 1, 'queda solo la reserva');
  assert.equal([...source.live][0].enabled, false, 'la reserva no capta audio');
  t.mock.timers.tick(MIC_KEEP_WARM_MS - 1);
  assert.equal(source.live.size, 1);
  t.mock.timers.tick(1);
  assert.equal(source.live.size, 0, 'micrófono apagado');
  await acquireMicStream();
  assert.equal(calls.getUserMedia, 2, 'pasado el plazo vuelve a abrirlo');
  t.mock.timers.reset();
}));

test('soltar dos veces la misma copia no cierra el micrófono de otro uso', async t => environment(async calls => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = await acquireMicStream();
  const b = await acquireMicStream();
  releaseMicStream(a); releaseMicStream(a);
  t.mock.timers.tick(MIC_KEEP_WARM_MS * 2);
  assert.equal(b.getAudioTracks()[0].readyState, 'live');
  assert.equal(calls.sources[0].live.size, 2, 'la copia en uso y la reserva siguen vivas');
  releaseMicStream(b);
  t.mock.timers.reset();
}));

test('antes del reconocimiento de voz se libera la reserva sin cortar copias en uso', async () => environment(async calls => {
  const enUso = await acquireMicStream();
  releaseMicHold();
  assert.equal(enUso.getAudioTracks()[0].readyState, 'live');
  assert.equal(calls.sources[0].live.size, 1);
  releaseMicStream(enUso);
}));

test('pedidos simultáneos comparten un solo aviso de permiso', async () => environment(async calls => {
  const [a, b] = await Promise.all([acquireMicStream(), acquireMicStream()]);
  assert.equal(calls.getUserMedia, 1);
  releaseMicStream(a); releaseMicStream(b); releaseMicHold();
}));

test('con permiso ya concedido no se vuelve a abrir el micrófono para comprobarlo', async () => environment(async calls => {
  assert.equal(await micPermissionState(), 'granted');
  assert.equal(await ensureMicPermission(), true);
  assert.equal(calls.getUserMedia, 0);
}, { permission: 'granted' }));

test('permiso denegado se informa sin abrir el micrófono', async () => environment(async calls => {
  assert.equal(await ensureMicPermission(), false);
  assert.equal(calls.getUserMedia, 0);
}, { permission: 'denied' }));

test('sin Permissions API se comprueba una vez y se deja el micrófono libre', async () => environment(async calls => {
  assert.equal(await micPermissionState(), 'unknown');
  assert.equal(await ensureMicPermission(), true);
  assert.equal(calls.getUserMedia, 1);
  assert.equal(calls.sources[0].live.size, 0);
}));

test('navegador sin clone() sigue funcionando con la captura directa', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let stops = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { stops++; } }] }) } } });
  resetMicStreamForTests();
  try {
    const stream = await acquireMicStream();
    releaseMicStream(stream);
    assert.equal(stops, 1);
  } finally { resetMicStreamForTests(); Object.defineProperty(globalThis, 'navigator', original); }
});

test('«volumen con los botones» pide el micrófono sin cancelación de eco, sin perder la reserva si no cambia', async t => environment(async calls => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const normal = await acquireMicStream();
  assert.equal(calls.constraints[0].echoCancellation, true);
  releaseMicStream(normal);
  setMicEchoCancellation(false);
  const sinEco = await acquireMicStream();
  assert.equal(calls.getUserMedia, 2, 'cambió la preferencia: captura nueva');
  assert.equal(calls.constraints[1].echoCancellation, false);
  assert.equal(calls.constraints[1].noiseSuppression, true);
  releaseMicStream(sinEco);
  const otra = await acquireMicStream();
  assert.equal(calls.getUserMedia, 2, 'misma preferencia: se reutiliza');
  releaseMicStream(otra);
  setMicEchoCancellation(true);
  t.mock.timers.reset();
}));

/** Dicta una vez de principio a fin con un grabador simulado sobre el micrófono compartido. */
async function dictateOnce(options, onRecording = async () => {}) {
  const saved = { recorder: globalThis.MediaRecorder, fetch: globalThis.fetch, window: Object.getOwnPropertyDescriptor(globalThis, 'window') };
  let recorder;
  globalThis.window = {};
  globalThis.MediaRecorder = class {
    static isTypeSupported() { return true; }
    constructor() { recorder = this; this.state = 'inactive'; this.mimeType = 'audio/mp4'; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob([new Uint8Array(500)]) }); this.onstop(); }
  };
  globalThis.fetch = async (_url, init) => Response.json(init.method ? { text: 'Resina.' } : { available: true });
  const { createAudioTranscription } = await import('../lib/dictation/audio-transcription.ts');
  const engine = createAudioTranscription();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  try {
    engine.start('', { onTranscript() {}, onError() {}, onEnd() {} }, options);
    for (let i = 0; i < 10 && recorder?.state !== 'recording'; i++) await settle();
    assert.equal(recorder.state, 'recording');
    await onRecording();
    engine.stop();
    for (let i = 0; i < 5; i++) await settle();
  } finally {
    engine.abort();
    globalThis.MediaRecorder = saved.recorder; globalThis.fetch = saved.fetch;
    if (saved.window) Object.defineProperty(globalThis, 'window', saved.window); else delete globalThis.window;
  }
}

test('al terminar un dictado normal el micrófono se apaga de inmediato (Luis, 22-dic-2026)', async () => environment(async calls => {
  await dictateOnce({}, async () => assert.ok(calls.sources[0].live.size > 0));
  assert.equal(calls.sources[0].live.size, 0, 'no queda ninguna captura viva');
}));

test('terminar un dictado no corta el micrófono que otro uso mantiene abierto', async () => environment(async calls => {
  const niza = await acquireMicStream();
  await dictateOnce({});
  assert.equal(niza.getAudioTracks()[0].readyState, 'live');
  assert.equal(calls.getUserMedia, 1);
  releaseMicStream(niza, 0);
  assert.equal(calls.sources[0].live.size, 0);
}));

test('el dictado guiado reabre el micrófono solo: reserva corta que luego se apaga', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await environment(async calls => {
      await dictateOnce({ stopOnSilenceMs: 3000 });
      assert.equal(calls.sources[0].live.size, 1);
      t.mock.timers.tick(MIC_GUIDED_WARM_MS);
      assert.equal(calls.sources[0].live.size, 0);
    });
  } finally { t.mock.timers.reset(); }
});
