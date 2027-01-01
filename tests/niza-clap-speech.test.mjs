import test from "node:test";
import assert from "node:assert/strict";
import { DoubleClapDetector, voicePeriodicity } from "../lib/niza-clap-detector.ts";

// Audio sintético a frecuencia de muestreo real, leído en ventanas solapadas como en el navegador.
function makeSignal(rate, seed = 1) {
  let state = seed >>> 0;
  const random = () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
  const samples = Float32Array.from({ length: rate * 3 }, () => (random() * 2 - 1) * 0.001);
  function clap(at, gain = 0.65) {
    const start = Math.round(rate * at);
    for (let i = 0; i < rate * 0.045; i++) {
      const t = i / rate;
      let value = (0.8 * Math.sin(2 * Math.PI * 2200 * t) + 0.2 * (random() * 2 - 1)) * Math.exp(-t / 0.004);
      if (t > 0.012) value += 0.12 * (random() * 2 - 1) * Math.exp(-(t - 0.012) / 0.007);
      samples[start + i] += gain * value;
    }
  }
  function vowel(at, duration = 0.16, pitch = 160) {
    const start = Math.round(rate * at);
    for (let i = 0; i < rate * duration; i++) {
      const t = i / rate, envelope = Math.min(1, t / 0.018, (duration - t) / 0.025);
      const phase = 2 * Math.PI * (pitch * t + 5 * t * t);
      samples[start + i] += 0.12 * envelope * (Math.sin(phase) + 0.38 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));
    }
  }
  return { samples, clap, vowel };
}
function wakeAt(samples, rate) {
  const detector = new DoubleClapDetector(rate), frame = new Float32Array(2048);
  for (let end = 2048; end < samples.length; end += Math.round(rate / 60)) {
    frame.set(samples.subarray(end - 2048, end));
    if (detector.process(frame, end * 1000 / rate) === 2) return end * 1000 / rate;
  }
  return null;
}

test("dos aplausos separados despiertan después de confirmar la pausa", () => {
  for (const rate of [16000, 44100, 48000]) for (let seed = 1; seed <= 6; seed++) {
    const a = makeSignal(rate, seed);
    a.clap(0.8 + seed * 0.002, 0.35); a.clap(1.17 + seed * 0.002);
    const time = wakeAt(a.samples, rate);
    assert.ok(time !== null && time >= 1570 && time < 1800, rate + " Hz, semilla " + seed);
  }
});

test("una voz con consonantes explosivas repetidas no despierta", () => {
  for (const rate of [16000, 44100, 48000]) for (let seed = 1; seed <= 6; seed++) {
    const a = makeSignal(rate, seed);
    for (let i = 0; i < 5; i++) {
      const at = 0.55 + i * 0.38;
      a.clap(at, 0.5); a.vowel(at + 0.025, 0.16, 110 + seed * 23);
    }
    assert.equal(wakeAt(a.samples, rate), null, rate + " Hz, semilla " + seed);
  }
});

test("la voz justo antes o después del par invalida la activación", () => {
  for (const rate of [44100, 48000]) {
    const before = makeSignal(rate);
    before.vowel(0.58, 0.19); before.clap(0.82); before.clap(1.18);
    assert.equal(wakeAt(before.samples, rate), null);
    const after = makeSignal(rate);
    after.clap(0.8); after.clap(1.17); after.vowel(1.22, 0.22);
    assert.equal(wakeAt(after.samples, rate), null);
  }
});

test("la voz no desarma la espera de futuros aplausos", () => {
  const rate = 48000, a = makeSignal(rate);
  a.vowel(0.52, 0.28); a.clap(1.35); a.clap(1.72);
  const time = wakeAt(a.samples, rate);
  assert.ok(time !== null && time >= 2100);
  const tone = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(2 * Math.PI * 160 * i / rate));
  assert.ok(voicePeriodicity(tone, rate) > 0.9);
});
