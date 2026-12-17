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

test('barra vertical: el 100 % queda en la mitad y la posición va y vuelve', async () => {
  const { positionToVolume, volumeToPosition } = await import('../lib/live-voice-volume.ts');
  assert.equal(volumeToPosition(50), 0);
  assert.equal(volumeToPosition(100), 0.5);
  assert.equal(volumeToPosition(300), 1);
  assert.equal(positionToVolume(0), 50);
  assert.equal(positionToVolume(1), 300);
  assert.equal(positionToVolume(0.49), 100, 'cerca de la mitad se pega al volumen normal');
  assert.equal(positionToVolume(0.52), 100);
  for (const value of [50, 75, 100, 150, 200, 250, 300]) assert.equal(positionToVolume(volumeToPosition(value)), value);
  assert.equal(positionToVolume(NaN), 100);
  assert.equal(positionToVolume(5), 300);
});

test('al arrastrar la barra no se desarma la cadena de audio en cada cruce del 100 %', async () => {
  const { made, factory } = fakeContext();
  resetVoiceVolumeForTests(factory);
  const audio = { muted: false, srcObject: null };
  bindVoiceOutput(audio, {});
  await changeVoiceVolume('set', 150, { dragging: true });
  await changeVoiceVolume('set', 100, { dragging: true });
  await changeVoiceVolume('set', 130, { dragging: true });
  assert.equal(made.length, 1, 'una sola cadena durante el arrastre');
  assert.equal(made[0].closed, false);
  assert.equal(made[0].gain.gain.value, 1.3);
  await changeVoiceVolume('set', 100, { dragging: true });
  assert.equal(audio.muted, true, 'en 100 % con la cadena viva el <audio> directo sigue en silencio (no suena doble)');
  await changeVoiceVolume('set', 100);
  assert.equal(made[0].closed, true, 'al soltar en 100 % vuelve al <audio> directo');
  assert.equal(audio.muted, false);
  resetVoiceVolumeForTests();
});

test('el panel usa la barra vertical en la pantalla del micrófono', async () => {
  const { readFileSync } = await import('node:fs');
  const panel = readFileSync(new URL('../components/gpt-live-panel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /<VoiceVolumeBar /);
  const bar = readFileSync(new URL('../components/voice-volume-bar.tsx', import.meta.url), 'utf8');
  assert.match(bar, /aria-orientation="vertical"/);
  assert.match(bar, /role="slider"/);
});

test("rapid drag shares a single pending graph; last change wins",async()=>{
  const {made,factory}=fakeContext({running:false});
  let resume;
  resetVoiceVolumeForTests(()=>{const ctx=factory();ctx.resume=()=>new Promise(resolve=>{resume=()=>{ctx.state="running";resolve();};});return ctx;});
  const audio={muted:false};bindVoiceOutput(audio,{});
  const first=changeVoiceVolume("set",150,{dragging:true});
  const last=changeVoiceVolume("set",250,{dragging:true});
  assert.equal(made.length,1);resume();await Promise.all([first,last]);
  assert.equal(made[0].gain.gain.value,2.5);assert.equal(audio.muted,true);
  resetVoiceVolumeForTests();
});

test("adjusting Niza output never changes unrelated audio, mic or native system volume",async()=>{
  const {made,factory}=fakeContext();
  resetVoiceVolumeForTests(factory);
  const microphone={enabled:true,volume:0.8,applyConstraints:()=>{throw Error("microphone touched");}};
  const music={volume:0.65,muted:false};
  const remote={getAudioTracks:()=>[{id:"remote-niza"}]};
  const audio={muted:false,srcObject:remote};
  bindVoiceOutput(audio,remote);
  await changeVoiceVolume("set",250);
  assert.equal(made[0].source.stream,remote);
  assert.equal(made[0].gain.gain.value,2.5);
  assert.equal(microphone.enabled,true);
  assert.equal(microphone.volume,0.8);
  assert.deepEqual(music,{volume:0.65,muted:false});
  await changeVoiceVolume("reset");
  assert.equal(audio.muted,false);
  resetVoiceVolumeForTests();
});
test("a failed rapid drag restores the last confirmed gain, not a speculative slider value",async()=>{
  const {factory}=fakeContext({running:false});
  let resume;
  resetVoiceVolumeForTests(()=>{const ctx=factory();ctx.resume=()=>new Promise(resolve=>{resume=resolve;});return ctx;});
  const audio={muted:false};bindVoiceOutput(audio,{});
  const first=changeVoiceVolume("set",150,{dragging:true});
  const last=changeVoiceVolume("set",250,{dragging:true});
  resume();const results=await Promise.all([first,last]);
  assert.equal(results[1].done,false);assert.equal(voiceVolume(),100);assert.equal(audio.muted,false);
  resetVoiceVolumeForTests();
});

test("la barra está presente antes de conectar, en Android y iPhone, dentro de una columna reservada", async () => {
 const {readFileSync}=await import("node:fs");
 const panel=readFileSync(new URL("../components/gpt-live-panel.tsx",import.meta.url),"utf8");
 const bar=readFileSync(new URL("../components/voice-volume-bar.tsx",import.meta.url),"utf8");
 assert.match(panel, /<NizaHandsFreeControls volume=\{<VoiceVolumeBar/);
 assert.doesNotMatch(panel, /listening\s*&&\s*<VoiceVolumeBar/);
 assert.match(bar, /grid-cols-\[40px_minmax\(0,1fr\)_40px\]/);
 assert.doesNotMatch(bar, /50vw|translate-y-1\/2|left:.*calc/);
 assert.match(bar, /pointer\.current === event\.pointerId/);
 const {made,factory}=fakeContext();
 resetVoiceVolumeForTests(factory);
 await changeVoiceVolume("set",200);
 assert.equal(voiceVolume(),200);
 assert.equal(made.length,0,"no se activa micrófono ni audio antes de conectar");
 const audio={muted:false};bindVoiceOutput(audio,{});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(made[0].gain.gain.value,2);
 resetVoiceVolumeForTests();
});
