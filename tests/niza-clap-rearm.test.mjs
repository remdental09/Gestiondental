import { clapTape } from "./niza-clap-tape.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { NizaClapWake } from "../lib/niza-clap-wake.ts";

const quiet = new Float32Array(2048);
const clap = () => {
  const samples = new Float32Array(2048);
  for (let i = 0; i < 960; i++) samples[800 + i] = Math.sin(2 * Math.PI * 2200 * i / 48000) * 0.45 * Math.exp(-i / 190);
  return samples;
};
const flush = () => new Promise(resolve => setImmediate(resolve));

function harness(getStream) {
  const snapshots = [], streams = [], frames = new Map();
  let nextFrame = 0, wakes = 0, closes = 0, contexts = 0, requests = 0;
  const tape = clapTape();
  const analyser = { fftSize: 2048, getFloatTimeDomainData: out => tape.read(out) };
  const context = {
    state: "running", sampleRate: 48000,
    resume: async () => undefined,
    close: async () => { closes++; },
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    createAnalyser: () => analyser,
  };
  const makeStream = () => {
    const track = { stopped: false, onended: null, stop() { this.stopped = true; } };
    const stream = { track, getTracks: () => [track], getAudioTracks: () => [track] };
    streams.push(stream);
    return stream;
  };
  let listener;
  listener = new NizaClapWake({
    createContext: () => { contexts++; return context; },
    getStream: () => { requests++; return getStream ? getStream(makeStream) : Promise.resolve(makeStream()); },
    releaseMic() {},
    requestFrame: callback => { const id = ++nextFrame; frames.set(id, callback); return id; },
    cancelFrame: id => frames.delete(id),
  }, snapshot => snapshots.push(snapshot), () => { wakes++; listener.setAvailable(false); });
  const frame = (value, time) => {
    tape.advance(time, value !== quiet);
    const entry = frames.entries().next().value;
    assert.ok(entry, "debe haber un cuadro de audio pendiente");
    frames.delete(entry[0]); entry[1](time);
  };
  const doubleClap = (offset = 0) => {
    for (const t of [0, 100, 200, 300, 340, 390]) frame(quiet, offset + t);
    frame(clap(), offset + 450);
    for (const t of [490, 520, 550]) frame(quiet, offset + t);
    frame(clap(), offset + 750);
    for (const t of [800, 900, 1000, 1200]) frame(quiet, offset + t);
  };
  return { listener, snapshots, streams, frames, doubleClap, get wakes() { return wakes; },
    get closes() { return closes; }, get contexts() { return contexts; }, get requests() { return requests; } };
}

test("dos aplausos vuelven a funcionar después de terminar cada conversación", async () => {
  const h = harness();
  h.listener.setAvailable(true);
  h.listener.enable();
  await flush();
  assert.equal(h.snapshots.at(-1).state, "listening");
  h.doubleClap();
  assert.equal(h.wakes, 1);
  assert.equal(h.streams[0].track.stopped, true);
  assert.equal(h.snapshots.at(-1).state, "paused");
  assert.equal(h.snapshots.at(-1).armed, true);
  assert.equal(h.frames.size, 0);
  assert.equal(h.requests, 1);
  h.listener.setAvailable(true);
  await flush();
  assert.equal(h.snapshots.at(-1).state, "listening");
  assert.equal(h.contexts, 1);
  h.doubleClap(2000);
  assert.equal(h.wakes, 2);
  assert.equal(h.streams[1].track.stopped, true);
  h.listener.stop();
  assert.equal(h.closes, 1);
});

test("un corte manual rearma la escucha; dormir a Niza impide rearmarla", async () => {
  const h = harness();
  h.listener.setAvailable(true); h.listener.enable(); await flush();
  h.listener.pause(); h.listener.setAvailable(false);
  assert.equal(h.streams[0].track.stopped, true);
  h.listener.setAvailable(true); await flush();
  assert.equal(h.requests, 2);
  assert.equal(h.snapshots.at(-1).state, "listening");
  h.listener.setAvailable(false); h.listener.stop(); h.listener.setAvailable(true); await flush();
  assert.equal(h.requests, 2);
  assert.equal(h.snapshots.at(-1).armed, false);
});

test("si la app se oculta durante el permiso, la captura tardía se libera", async () => {
  let resolveOld;
  let first = true;
  const h = harness(make => first ? (first = false, new Promise(resolve => { resolveOld = () => resolve(make()); })) : Promise.resolve(make()));
  h.listener.setAvailable(true); h.listener.enable();
  h.listener.setAvailable(false);
  h.listener.setAvailable(true); await flush();
  resolveOld(); await flush();
  assert.equal(h.streams[0].track.stopped, false);
  assert.equal(h.streams[1].track.stopped, true);
  assert.equal(h.snapshots.at(-1).state, "listening");
  h.listener.stop();
  assert.equal(h.streams[0].track.stopped, true);
});

test("un permiso denegado desactiva la espera y evita reintentos continuos", async () => {
  const h = harness(() => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" })));
  h.listener.setAvailable(true); h.listener.enable(); await flush();
  assert.equal(h.snapshots.at(-1).state, "off");
  assert.match(h.snapshots.at(-1).notice, /Permite el micrófono/);
  h.listener.setAvailable(false); h.listener.setAvailable(true); await flush();
  assert.equal(h.requests, 1);
});
