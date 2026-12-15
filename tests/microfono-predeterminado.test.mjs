import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as micStream from '../lib/mic-stream.ts';
import { acquireMicStream, releaseMicStream, resetMicStreamForTests } from '../lib/mic-stream.ts';

// Un solo micrófono: el predeterminado del equipo (15-dic-2026). Sin elegir, listar ni cambiar a «otro».

class Track {
  constructor() { this.enabled = true; this.readyState = 'live'; this.muted = false; }
  stop() { this.readyState = 'ended'; }
}
class Stream {
  constructor() { this.tracks = [new Track()]; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks; }
  clone() { const s = new Stream(); s.tracks[0].muted = this.tracks[0].muted; return s; }
}

async function env(callback, stored = {}) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const calls = [];
  const masters = [];
  const storage = new Map(Object.entries(stored));
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: {
    getUserMedia: async ({ audio }) => { calls.push(audio); const s = new Stream(); masters.push(s); return s; },
  } } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } });
  resetMicStreamForTests();
  try { await callback(calls, masters, storage); }
  finally {
    resetMicStreamForTests();
    Object.defineProperty(globalThis, 'navigator', original);
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage); else delete globalThis.localStorage;
  }
}

test('el micrófono se pide sin dispositivo: es el predeterminado del equipo', async () => env(async calls => {
  releaseMicStream(await acquireMicStream());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].deviceId, undefined);
}));

test('una elección guardada por la versión anterior se borra y no se usa', async () => env(async (calls, _masters, storage) => {
  assert.equal(storage.get('speakdent-mic-device'), 'usb-1');
  releaseMicStream(await acquireMicStream());
  assert.equal(calls[0].deviceId, undefined);
  assert.equal(storage.has('speakdent-mic-device'), false);
}, { 'speakdent-mic-device': 'usb-1' }));

test('una reserva «muted» (volver de segundo plano o de una llamada) no se reutiliza: se abre de nuevo', async t => env(async (calls, masters) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  releaseMicStream(await acquireMicStream());
  masters[0].tracks[0].muted = true;
  const again = await acquireMicStream();
  assert.equal(calls.length, 2);
  assert.equal(again.getAudioTracks()[0].muted, false);
  assert.equal(calls[1].deviceId, undefined, 'tampoco busca otro micrófono');
  releaseMicStream(again);
  t.mock.timers.reset();
}));

test('ya no existe la lista, la elección ni la búsqueda de otro micrófono', () => {
  for (const name of ['listMicDevices', 'nextMicDevice', 'preferredMicId', 'setPreferredMicId', 'MIC_DEVICE_KEY']) assert.equal(name in micStream, false, name);
});

test('el panel de Niza no muestra selector, medidor ni mensajes de micrófono', () => {
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  for (const forbidden of ['niza-mic-select', 'niza-mic-level', 'listMicDevices', 'nextMicDevice', 'micLevel', 'Se perdió el micrófono', 'No se pudo cambiar el micrófono', 'elige otro micrófono']) assert.equal(panel.includes(forbidden), false, forbidden);
});
