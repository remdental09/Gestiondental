import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { DoubleClapDetector } from "../lib/niza-clap-detector.ts";
import { NizaClapWake, CLAP_WORKLET } from "../lib/niza-clap-wake.ts";
import { acquireMicStream, applyMicProcessing, resetMicStreamForTests } from "../lib/mic-stream.ts";
import { noteEmptyWakeSound, noteWakeText, matchesNizaWake } from "../components/use-niza-wake.ts";
import { isInstallAsset } from "../lib/install-app.ts";
import { clapTape } from "./niza-clap-tape.mjs";
import { voiceLayerRules } from "../lib/niza-rules.ts";

const rate = 48000;
function random(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 2147483648 - 1; };
}
/** Sala con ruido de fondo; `clap` agrega un golpe de brillo dado (Hz) con el eco de la sala. */
function room({ seconds = 3, noise = 0.001, noiseFrom = 0, echo = 0, seed = 1 }) {
  const next = random(seed);
  const samples = Float32Array.from({ length: rate * seconds }, (_, i) => next() * (i / rate >= noiseFrom ? noise : 0.001));
  const clap = (at, { gain = 0.5, hz = 1700, tau = 0.004 } = {}) => {
    const start = Math.round(rate * at);
    for (let i = 0; i < rate * (echo ? echo * 1.2 : 0.05); i++) {
      const t = i / rate;
      const direct = Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / tau);
      const tail = echo && t > 0.003 ? 0.2 * next() * Math.exp(-6.9 * t / echo) : 0;
      if (start + i < samples.length) samples[start + i] += gain * (direct + tail);
    }
  };
  return { samples, clap };
}
function wakeAt(samples) {
  const detector = new DoubleClapDetector(rate), frame = new Float32Array(2048);
  for (let end = 2048; end < samples.length; end += 1024) {
    frame.set(samples.subarray(end - 2048, end));
    if (detector.process(frame, end * 1000 / rate) === 2) return end / rate;
  }
  return null;
}

test("dos aplausos de palma (1,7 kHz) despiertan, rápidos o pausados", () => {
  for (const gap of [0.16, 0.2, 0.3, 0.5, 0.8, 1.15]) {
    const a = room({}); a.clap(1); a.clap(1 + gap, { gain: 0.35 });
    assert.ok(wakeAt(a.samples), "separación " + gap);
  }
});

test("el eco de una sala con superficies duras no anula los aplausos", () => {
  for (const echo of [0.4, 0.7]) for (const gap of [0.25, 0.45]) for (let seed = 1; seed <= 3; seed++) {
    const a = room({ echo, seed }); a.clap(1); a.clap(1 + gap);
    assert.ok(wakeAt(a.samples), `eco ${echo}, separación ${gap}, semilla ${seed}`);
  }
});

test("un compresor o la aspiración que parte después no deja sordo al detector", () => {
  const a = room({ seconds: 5, noise: 0.05, noiseFrom: 1 });
  a.clap(3.5, { gain: 0.7 }); a.clap(3.9, { gain: 0.7 });
  const at = wakeAt(a.samples);
  assert.ok(at && at > 3.9);
});

test("un solo aplauso, dos golpes graves o el ruido solo no despiertan", () => {
  const one = room({ echo: 0.5 }); one.clap(1.2);
  assert.equal(wakeAt(one.samples), null);
  const thuds = room({ echo: 0.4 }); thuds.clap(1, { hz: 120, tau: 0.03, gain: 0.7 }); thuds.clap(1.4, { hz: 120, tau: 0.03, gain: 0.7 });
  assert.equal(wakeAt(thuds.samples), null);
  assert.equal(wakeAt(room({ noise: 0.05, noiseFrom: 1 }).samples), null);
});

test("teclear, hacer clic, conversar entre golpes o aplaudir de corrido no despierta", () => {
  // Teclas: golpes secos más agudos que una palma (sobre 4,9 kHz medidos).
  const keys = room({ seconds: 6 });
  for (let t = 1; t < 5; t += 0.37) keys.clap(t, { hz: 7000, gain: 0.4 });
  assert.equal(wakeAt(keys.samples), null);
  const pair = room({}); pair.clap(1, { hz: 7000 }); pair.clap(1.3, { hz: 7000 });
  assert.equal(wakeAt(pair.samples), null, "dos teclas");
  for (const gap of [0.2, 0.35, 0.6]) {
    const applause = room({ seconds: 6 });
    for (let t = 1; t < 5; t += gap) applause.clap(t);
    assert.equal(wakeAt(applause.samples), null, "aplauso continuo cada " + gap);
  }
  const uneven = room({}); uneven.clap(1, { gain: 0.8 }); uneven.clap(1.4, { gain: 0.15 });
  assert.equal(wakeAt(uneven.samples), null, "dos golpes de fuerza muy distinta");
  const between = room({}); between.clap(1); between.clap(1.3, { hz: 7000, gain: 0.2 }); between.clap(1.6);
  assert.equal(wakeAt(between.samples), null, "otro golpe en medio");
  const early = room({}); early.clap(0.8, { hz: 7000, gain: 0.3 }); early.clap(1.1); early.clap(1.5);
  assert.equal(wakeAt(early.samples), null, "sin silencio antes");
});

// Como Chrome: acepta applyConstraints, pero la pista abierta sigue igual.
function chromeStream(processing) {
  const track = {
    enabled: true, readyState: "live", muted: false, onended: null,
    stop() { this.readyState = "ended"; },
    async applyConstraints() {},
    getSettings: () => ({ echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing }),
  };
  const stream = { active: true, track, getTracks: () => [track], getAudioTracks: () => [track], clone: () => chromeStream(processing) };
  return stream;
}

test("la conversación abierta con aplausos recupera la cancelación de eco en Chrome", async () => {
  const requests = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async ({ audio }) => { requests.push(audio); return chromeStream(true); } } } });
  try {
    resetMicStreamForTests();
    const raw = chromeStream(false);
    const voice = await acquireMicStream(raw);
    assert.notEqual(voice, raw);
    assert.equal(raw.track.readyState, "ended");
    assert.equal(requests[0].echoCancellation, true);
    const good = chromeStream(true);
    assert.equal(await acquireMicStream(good), good);
    const noisy = chromeStream(true);
    noisy.track.getSettings = () => ({ echoCancellation: true, noiseSuppression: false });
    assert.equal(await acquireMicStream(noisy), noisy, "sin filtro de ruido, pero con eco resuelto, no se reabre");
    assert.equal(requests.length, 1);
  } finally {
    resetMicStreamForTests();
    if (previous) Object.defineProperty(globalThis, "navigator", previous); else delete globalThis.navigator;
  }
  // Un navegador que no informa el estado conserva la pista (iPhone: no volver a pedir el micrófono).
  assert.equal(await applyMicProcessing({ applyConstraints: async () => {} }, { echoCancellation: true }), true);
});

const settle = () => new Promise(resolve => setTimeout(resolve, 5));
function clapListener(wake = () => {}, requestFrame = () => 1) {
  const captures = [];
  const context = {
    state: "running", sampleRate: rate, resume: async () => {}, close: async () => {},
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    createAnalyser: () => ({ getFloatTimeDomainData() {} }),
  };
  const listener = new NizaClapWake({
    createContext: () => context,
    getStream: async () => { const s = chromeStream(false); captures.push(s); return s; },
    releaseMic() {}, requestFrame, cancelFrame() {},
  }, () => {}, wake);
  return { listener, captures, context };
}

test("tras conversar, los aplausos no reutilizan un micrófono con filtro de ruido", async () => {
  const { listener, captures } = clapListener();
  listener.setAvailable(true); listener.enable(); await settle();
  listener.setAvailable(false);
  listener.returnAfterVoice(chromeStream(true));
  listener.setAvailable(true); await settle();
  assert.equal(captures.length, 2, "abre una captura sin filtro");
  assert.equal(captures[1].track.readyState, "live");
  listener.stop();
  assert.ok(captures.every(s => s.track.readyState === "ended"));
});

test("el lector de audio entrega bloques seguidos y los dos aplausos despiertan", async () => {
  // El archivo público, ejecutado como en el hilo de audio.
  let Tap;
  const blocks = [];
  vm.runInNewContext(readFileSync(new URL("../public" + CLAP_WORKLET, import.meta.url), "utf8"), {
    Float32Array,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: data => blocks.push(data) }; } },
    registerProcessor: (name, type) => { assert.equal(name, "niza-clap-tap"); Tap = type; },
  });
  const a = room({ echo: 0.4 }); a.clap(1); a.clap(1.35);
  const processor = new Tap();
  for (let i = 0; i + 128 <= a.samples.length; i += 128) assert.equal(processor.process([[a.samples.subarray(i, i + 128)]]), true);
  assert.equal(processor.process([[]]), true);
  assert.equal(blocks.length, Math.floor(a.samples.length / 1024));

  let wakes = 0, node;
  const { listener, captures, context } = clapListener(() => { wakes++; listener.setAvailable(false); });
  context.audioWorklet = { addModule: async url => assert.equal(url, CLAP_WORKLET) };
  globalThis.AudioWorkletNode = function () { return node = { port: { onmessage: null }, disconnect() {} }; };
  try {
    listener.setAvailable(true); listener.enable(); await settle();
    const deliver = node.port.onmessage;
    for (const data of blocks) deliver({ data });
    assert.equal(wakes, 1);
    assert.equal(captures[0].track.readyState, "ended");
  } finally { listener.stop(); delete globalThis.AudioWorkletNode; }
  assert.ok(isInstallAsset(CLAP_WORKLET), "el Worker debe servir el archivo");
});

test("dos aplausos valen caigan donde caigan: lectura por cuadros lenta o equipo a 96 kHz", async () => {
  for (const { sampleRate, fps } of [{ sampleRate: 48000, fps: 60 }, { sampleRate: 48000, fps: 30 }, { sampleRate: 48000, fps: 10 }, { sampleRate: 96000, fps: 30 }, { sampleRate: 96000, fps: 0 }]) {
    for (let offset = 0; offset < 34; offset += 1.7) {
      const tape = clapTape(sampleRate);
      let wakes = 0, frame, node;
      const { listener, context } = clapListener(() => { wakes++; listener.setAvailable(false); }, callback => { frame = callback; return 1; });
      context.sampleRate = sampleRate;
      context.createAnalyser = () => ({ getFloatTimeDomainData: out => tape.read(out) });
      if (!fps) {
        context.audioWorklet = { addModule: async () => {} };
        globalThis.AudioWorkletNode = function () { return node = { port: { onmessage: null }, disconnect() {} }; };
      }
      try {
        listener.setAvailable(true); listener.enable(); await settle();
        tape.clapAt(1000 + offset); tape.clapAt(1350 + offset);
        const hop = fps ? 1000 / fps : 1024000 / sampleRate;
        for (let now = 0; now < 2300 && !wakes; now += hop) {
          tape.advance(now);
          if (fps) frame(now);
          else { const data = new Float32Array(1024); tape.read(data); node.port.onmessage({ data }); }
        }
        assert.equal(wakes, 1, `${sampleRate} Hz, ${fps || "hilo de audio"}, desfase ${offset}`);
      } finally { listener.stop(); delete globalThis.AudioWorkletNode; }
    }
  }
});

test("si los aplausos no abrieron la conversación, la escucha vuelve sola", async t => {
  const { listener, captures, context } = clapListener();
  let node;
  context.audioWorklet = { addModule: async () => {} };
  globalThis.AudioWorkletNode = function () { return node = { port: { onmessage: null }, disconnect() {} }; };
  try {
    listener.setAvailable(true); listener.enable(); await settle();
    const a = room({}); a.clap(1); a.clap(1.35);
    const deliver = node.port.onmessage;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (let i = 0; i + 1024 <= a.samples.length; i += 1024) deliver({ data: a.samples.slice(i, i + 1024) });
    assert.equal(captures.length, 1);
    t.mock.timers.tick(3000);
    t.mock.timers.reset();
    await settle();
    assert.equal(captures.length, 2);
  } finally { listener.stop(); delete globalThis.AudioWorkletNode; }
});

test("una tos o un ruido no cambia la escucha de la frase si ya funcionó", () => {
  const mode = { singleUtterance: false, transcribed: false, empties: 0 };
  noteWakeText(mode);
  assert.equal(noteEmptyWakeSound(mode), "restart");
  for (let i = 0; i < 5; i++) assert.equal(noteEmptyWakeSound(mode), "keep");
  assert.equal(mode.singleUtterance, false);
  // Navegador que nunca entrega texto en modo continuo: pasa a frase por frase a la segunda.
  const broken = { singleUtterance: false, transcribed: false, empties: 0 };
  assert.equal(noteEmptyWakeSound(broken), "restart");
  assert.equal(noteEmptyWakeSound(broken), "single");
  assert.equal(broken.singleUtterance, true);
});

test("la muletilla pegada al nombre también despierta", () => {
  for (const phrase of ["Eniza despierta", "Nizan despierta", "Niza, espierta", "Niza despiértame"]) assert.equal(matchesNizaWake(phrase), true, phrase);
  for (const phrase of ["ni se despierta", "Denisa despierta", "Luisa despierta con dolor"]) assert.equal(matchesNizaWake(phrase), false, phrase);
});

test("la capa que habla sabe que un ruido no es una petición", () => {
  assert.match(voiceLayerRules(), /Responde solo a palabras dirigidas a ti\. Ante golpes, tos, aplausos/);
});
