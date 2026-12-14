import test from 'node:test';
import assert from 'node:assert/strict';
import { micEnded, ROUTE_SETTLE_MS, setCallAudioSession, showNizaInMediaSession, VOICE_RESUME_DELAYS_MS, watchAudioRoute } from '../lib/live-audio-route.ts';

class Emitter {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { (this.listeners.get(type) ?? this.listeners.set(type, new Set()).get(type)).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  emit(type) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn(); }
  count(type) { return this.listeners.get(type)?.size ?? 0; }
}
class Track extends Emitter { constructor() { super(); this.readyState = 'live'; } end() { this.readyState = 'ended'; this.emit('ended'); } }
const streamOf = track => ({ getAudioTracks: () => [track] });
class Audio extends Emitter {
  constructor() { super(); this.paused = false; this.srcObject = {}; this.plays = 0; this.failures = 0; }
  play() { this.plays++; if (this.failures > 0) { this.failures--; return Promise.reject(new Error('NotAllowed')); } this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; this.emit('pause'); }
}
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ open = true, replaceOk = true, noMic = false } = {}) {
  const state = { track: new Track(), audio: new Audio(), open, replaced: 0, recovered: [], failed: [], visible: true };
  const page = new Emitter(), devices = new Emitter();
  state.stream = noMic ? null : streamOf(state.track);
  const watch = watchAudioRoute({
    stream: () => state.stream,
    audio: () => state.audio,
    open: () => state.open,
    visible: () => state.visible,
    onVisibility: fn => { page.addEventListener('v', fn); return () => page.removeEventListener('v', fn); },
    onDeviceChange: fn => { devices.addEventListener('d', fn); return () => devices.removeEventListener('d', fn); },
    replaceMic: async () => { state.replaced++; if (!replaceOk) return false; state.track = new Track(); state.stream = streamOf(state.track); return true; },
    onRecovered: what => state.recovered.push(what),
    onFailed: what => state.failed.push(what),
  });
  return { state, page, devices, stop: watch.stop, sync: watch.sync };
}

test('el micrófono que se corta al conectar el auto se reemplaza sin cortar la conversación', async () => {
  const { state, stop } = setup();
  const first = state.track;
  first.end();
  await flush();
  assert.equal(state.replaced, 1);
  assert.notEqual(state.track, first);
  assert.deepEqual(state.recovered, ['mic']);
  assert.equal(first.count('ended'), 0, 'ya no se vigila la pista vieja');
  state.track.end();
  await flush();
  assert.equal(state.replaced, 2, 'la pista nueva también se vigila');
  stop();
});

test('al cambiar los dispositivos (Bluetooth del auto) pide el micrófono por la ruta nueva tras asentarse', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, devices, stop } = setup();
  devices.emit('d'); devices.emit('d');
  t.mock.timers.tick(ROUTE_SETTLE_MS - 1);
  assert.equal(state.replaced, 0);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(state.replaced, 1, 'dos avisos seguidos = un solo cambio');
  stop();
  t.mock.timers.reset();
});

test('si el sistema pausa la voz de Niza (llamada, GPS), se reanuda con reintentos', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, stop } = setup();
  state.audio.failures = 1;
  state.audio.pause();
  t.mock.timers.tick(VOICE_RESUME_DELAYS_MS[0]);
  await flush();
  assert.equal(state.audio.paused, true, 'primer intento rechazado');
  t.mock.timers.tick(VOICE_RESUME_DELAYS_MS[0]);
  await flush();
  assert.equal(state.audio.paused, false);
  assert.deepEqual(state.recovered, ['voice']);
  stop();
  t.mock.timers.reset();
});

test('si no se puede reanudar la voz, avisa una vez en vez de quedar muda en silencio', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, stop } = setup();
  state.audio.failures = 99;
  state.audio.pause();
  for (const ms of [VOICE_RESUME_DELAYS_MS[0], ...VOICE_RESUME_DELAYS_MS]) { t.mock.timers.tick(ms); await flush(); }
  assert.deepEqual(state.failed, ['voice']);
  stop();
  t.mock.timers.reset();
});

test('al volver a la app revisa micrófono y voz', async () => {
  const { state, page, stop } = setup();
  state.track.readyState = 'ended';
  state.audio.paused = true;
  page.emit('v');
  await flush();
  assert.equal(state.replaced, 1);
  assert.equal(state.audio.paused, false);
  stop();
});

test('sin conversación abierta o después de colgar no toca nada', async () => {
  const closed = setup({ open: false });
  closed.state.track.end(); closed.state.audio.pause();
  await flush();
  assert.equal(closed.state.replaced, 0);
  const { state, page, stop } = setup();
  stop();
  state.track.end(); page.emit('v');
  await flush();
  assert.equal(state.replaced, 0);
});

test('si no logra un micrófono nuevo, lo dice', async () => {
  const { state, stop } = setup({ replaceOk: false });
  state.track.end();
  await flush();
  assert.deepEqual(state.failed, ['mic']);
  stop();
});

test('micEnded y sesiones de audio del navegador', () => {
  assert.equal(micEnded(null), true);
  const track = new Track();
  assert.equal(micEnded(streamOf(track)), false);
  track.readyState = 'ended';
  assert.equal(micEnded(streamOf(track)), true);
  const nav = { audioSession: { type: 'auto' } };
  setCallAudioSession(true, nav); assert.equal(nav.audioSession.type, 'play-and-record');
  setCallAudioSession(false, nav); assert.equal(nav.audioSession.type, 'auto');
  setCallAudioSession(true, {});
  const session = { metadata: null };
  showNizaInMediaSession(true, session, class { constructor(init) { Object.assign(this, init); } });
  assert.equal(session.metadata.title, 'Niza');
  assert.equal(session.playbackState, 'playing');
  showNizaInMediaSession(false, session, class {});
  assert.equal(session.metadata, null);
});

test('si el micrófono llega después de abrir la sesión o cambia el <audio>, sync vuelve a vigilarlos', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, sync, stop } = setup({ noMic: true });
  assert.deepEqual(state.failed, [], 'sin micrófono todavía no es una falla');
  state.stream = streamOf(state.track);
  const oldAudio = state.audio;
  state.audio = new Audio();
  sync();
  assert.equal(oldAudio.count('pause'), 0, 'suelta el <audio> anterior');
  state.track.end();
  await flush();
  assert.equal(state.replaced, 1);
  state.audio.pause();
  t.mock.timers.tick(VOICE_RESUME_DELAYS_MS[0]);
  await flush();
  assert.equal(state.audio.paused, false);
  stop();
  t.mock.timers.reset();
});

test('al terminar la conversación el micrófono se apaga de inmediato para que la música del teléfono reanude', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  const i = src.indexOf('releaseMicStream(streamRef.current);\n');
  assert.ok(i > 0);
  const after = src.slice(i, i + 700);
  assert.match(after, /releaseMicHold\(\);/);
  assert.match(after, /setCallAudioSession\(false\);/);
  assert.doesNotMatch(src, /niza-button-volume/);
  assert.match(src, /localStorage\.removeItem\(NIZA_BUTTON_VOLUME_KEY\)/);
  assert.doesNotMatch(src, /getItem\(NIZA_BUTTON_VOLUME_KEY\)/);
});

function setupMuted({ refreshMutedMic }) {
  const state = { track: new Track(), replaced: 0, visible: true };
  state.track.muted = true;
  const page = new Emitter();
  const watch = watchAudioRoute({
    stream: () => streamOf(state.track),
    audio: () => null,
    open: () => true,
    visible: () => state.visible,
    refreshMutedMic,
    onVisibility: fn => { page.addEventListener('v', fn); return () => page.removeEventListener('v', fn); },
    onDeviceChange: () => () => {},
    replaceMic: async () => { state.replaced++; const next = new Track(); next.muted = true; state.track = next; return true; },
  });
  return { state, page, watch };
}

test('computador: una pista «muted» no se reemplaza al abrir ni en cada render (Niza no oía en PC)', async () => {
  const { state, page, watch } = setupMuted({ refreshMutedMic: false });
  for (let i = 0; i < 20; i++) { watch.sync(); await flush(); }
  page.emit('v'); await flush();
  assert.equal(state.replaced, 0);
  watch.stop();
});

test('teléfono: la pista «muted» se reemplaza una vez al volver a la app, no en cada render', async () => {
  const { state, page, watch } = setupMuted({ refreshMutedMic: true });
  for (let i = 0; i < 20; i++) { watch.sync(); await flush(); }
  assert.equal(state.replaced, 0, 'al abrir y en cada render no se toca');
  page.emit('v'); await flush(); await flush();
  assert.equal(state.replaced, 1);
  watch.stop();
});
