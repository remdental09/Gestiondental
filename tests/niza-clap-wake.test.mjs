import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DoubleClapDetector, clapFrameFeatures } from "../lib/niza-clap-detector.ts";

const quiet = new Float32Array(2048);
const clap = () => {
  const samples = new Float32Array(2048);
  for (let i = 0; i < 48; i++) samples[800 + i] = (i % 2 ? -1 : 1) * 0.35 * Math.exp(-i / 12);
  return samples;
};
function calibrated() {
  const detector = new DoubleClapDetector();
  for (const t of [0, 100, 200, 300, 340, 390]) detector.process(quiet, t);
  return detector;
}

test("dos transitorios separados despiertan una sola vez", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  assert.equal(d.process(clap(), 465), 1);
  for (const t of [490, 520, 550]) d.process(quiet, t);
  assert.equal(d.process(clap(), 750), 1);
  assert.equal(d.process(quiet, 800), 1);
  assert.equal(d.process(quiet, 970), 2);
  assert.equal(d.process(quiet, 1000), 2);
});

test("un aplauso repetido en ventanas solapadas no cuenta dos veces", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  for (const t of [470, 490, 520, 600, 700]) assert.notEqual(d.process(clap(), t), 2);
  assert.equal(d.process(quiet, 1700), 0);
});

test("descarta impulsos demasiado próximos o separados y vuelve a contar", () => {
  const d = calibrated();
  assert.equal(d.process(clap(), 450), 1);
  d.process(quiet, 470); d.process(quiet, 515);
  assert.equal(d.process(clap(), 540), 1);
  d.process(quiet, 580); d.process(quiet, 630);
  assert.equal(d.process(clap(), 1800), 1);
  d.process(quiet, 1840); d.process(quiet, 1890);
  assert.equal(d.process(clap(), 2100), 1);
  assert.equal(d.process(quiet, 2320), 2);
});

test("un tono sostenido y ruido bajo no activan la escucha", () => {
  const d = calibrated();
  const tone = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.18) * 0.3);
  const noise = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 2.7) * 0.005);
  assert.ok(clapFrameFeatures(clap()).crest > 2.8);
  for (let t = 500; t < 2000; t += 20) assert.equal(d.process(t % 40 ? tone : noise, t), 0);
});

test("la espera por aplausos usa micrófono local y conserva la activación por frase", () => {
  const hook = readFileSync(new URL("../components/use-niza-clap-wake.ts", import.meta.url), "utf8");
  const listener = readFileSync(new URL("../lib/niza-clap-wake.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.match(hook, /getUserMedia/);
  assert.match(listener, /createMediaStreamSource/);
  assert.doesNotMatch(hook + listener, /fetch\(|RTCPeerConnection|SpeechRecognition|MediaRecorder/);
  assert.match(listener, /this\.pause\(\);\s*this\.wake\(\)/);
  assert.match(hook, /visibilitychange/);
  assert.match(panel, /claps\.enable\(\)/);
  assert.match(panel, /void wake\.enable\(\)/);
});
