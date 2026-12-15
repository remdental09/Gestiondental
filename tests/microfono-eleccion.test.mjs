import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireMicStream, releaseMicStream, resetMicStreamForTests, nextMicDevice, listMicDevices } from '../lib/mic-stream.ts';

class Track {
  constructor(deviceId) { this.enabled = true; this.readyState = 'live'; this.muted = false; this.deviceId = deviceId; }
  stop() { this.readyState = 'ended'; }
  getSettings() { return { deviceId: this.deviceId }; }
}
class Stream {
  constructor(deviceId) { this.tracks = [new Track(deviceId)]; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks; }
  clone() { const s = new Stream(this.tracks[0].deviceId); s.tracks[0].muted = this.tracks[0].muted; return s; }
}

async function env(callback, devices = []) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const calls = [];
  const masters = [];
  const value = { mediaDevices: {
    getUserMedia: async ({ audio }) => { calls.push(audio); const id = audio.deviceId?.exact ?? 'default'; const s = new Stream(id); masters.push(s); return s; },
    enumerateDevices: async () => devices,
  } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value });
  resetMicStreamForTests();
  try { await callback(calls, masters); }
  finally { resetMicStreamForTests(); Object.defineProperty(globalThis, 'navigator', original); }
}

test('con un micrófono elegido se pide ese dispositivo', async () => env(async calls => {
  const stream = await acquireMicStream('usb-1');
  assert.deepEqual(calls[0].deviceId, { exact: 'usb-1' });
  releaseMicStream(stream);
}));

test('una reserva «muted» (volver de segundo plano) no se reutiliza: se abre de nuevo', async t => env(async (calls, masters) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  releaseMicStream(await acquireMicStream());
  masters[0].tracks[0].muted = true;
  const again = await acquireMicStream();
  assert.equal(calls.length, 2);
  assert.equal(again.getAudioTracks()[0].muted, false);
  releaseMicStream(again);
  t.mock.timers.reset();
}));

test('otro micrófono pedido con la reserva viva abre ese y no el anterior', async t => env(async calls => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  releaseMicStream(await acquireMicStream('a'));
  const b = await acquireMicStream('b');
  assert.equal(calls.length, 2);
  assert.equal(b.getAudioTracks()[0].getSettings().deviceId, 'b');
  releaseMicStream(b);
  t.mock.timers.reset();
}));

test('nextMicDevice salta el actual, su duplicado de grupo y los ya probados', () => {
  const list = [
    { id: 'a', label: 'ASUS', groupId: 'g1' }, { id: 'b', label: 'ASUS 2', groupId: 'g1' },
    { id: 'c', label: 'Auricular', groupId: 'g2' }, { id: 'd', label: 'Webcam', groupId: 'g3' },
  ];
  assert.equal(nextMicDevice(list, { id: 'a', groupId: 'g1' })?.id, 'c');
  assert.equal(nextMicDevice(list, { id: 'a', groupId: 'g1' }, ['c'])?.id, 'd');
  assert.equal(nextMicDevice(list, { id: 'a', groupId: 'g1' }, ['c', 'd']), null);
});

test('listMicDevices solo trae entradas de audio y quita «predeterminado» duplicado', async () => env(async () => {
  const list = await listMicDevices();
  assert.deepEqual(list.map(d => d.id), ['x', 'y']);
}, [
  { kind: 'audioinput', deviceId: 'default', label: 'Predeterminado', groupId: 'g' },
  { kind: 'audioinput', deviceId: 'x', label: 'Mic X', groupId: 'g' },
  { kind: 'audioinput', deviceId: 'communications', label: 'Com', groupId: 'g' },
  { kind: 'audioinput', deviceId: 'y', label: '', groupId: 'h' },
  { kind: 'videoinput', deviceId: 'v', label: 'Cam', groupId: 'z' },
]));
