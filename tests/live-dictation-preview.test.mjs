import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewTranscript, nextPreviewTurn, startRealtimePreview } from '../lib/dictation/live-preview.ts';

test('los deltas aparecen durante el dictado y cada turno final reemplaza su borrador', () => {
  const update = createPreviewTranscript();
  assert.equal(update({type:'input_audio_buffer.committed', item_id:'a'}), '');
  assert.equal(update({type:'conversation.item.input_audio_transcription.delta', item_id:'a', delta:'Pieza'}), 'Pieza');
  assert.equal(update({type:'conversation.item.input_audio_transcription.delta', item_id:'a', delta:' tres'}), 'Pieza tres');
  update({type:'input_audio_buffer.committed', item_id:'b'});
  assert.equal(update({type:'conversation.item.input_audio_transcription.completed', item_id:'b', transcript:'Resina.'}), 'Pieza tres Resina.');
  assert.equal(update({type:'conversation.item.input_audio_transcription.completed', item_id:'a', transcript:'Pieza 3.'}), 'Pieza 3. Resina.');
});

test('sin WebRTC el respaldo de grabación sigue disponible', () => {
  const stop = startRealtimePreview({}, () => assert.fail('no debe emitir texto'));
  assert.doesNotThrow(stop);
  assert.doesNotThrow(stop);
});

test('la vista WebRTC comparte la pista, confirma voz y se cierra sin detener el grabador', async t => {
  const saved = { peer: globalThis.RTCPeerConnection, context: globalThis.AudioContext, fetch: globalThis.fetch, now: Date.now };
  let peer, tick, now = 1000, stopped = false;
  const sent = [], statuses = [], texts = [];
  const track = { stop() { stopped = true; } };
  const stream = { getAudioTracks: () => [track] };
  class Peer {
    constructor() { peer = this; this.channel = { readyState: 'open', send: value => sent.push(JSON.parse(value)) }; }
    addTrack(value, source) { assert.equal(value, track); assert.equal(source, stream); }
    createDataChannel() { return this.channel; }
    async createOffer() { return { sdp: 'offer' }; }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() { this.closed = true; }
  }
  class Context {
    state = 'running';
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(samples) { samples.fill(now < 2000 ? 0.1 : 0); } }; }
    createMediaStreamSource() { return { connect() {} }; }
    async close() { this.state = 'closed'; }
  }
  globalThis.RTCPeerConnection = Peer; globalThis.AudioContext = Context; Date.now = () => now;
  globalThis.fetch = async url => url.includes('live-session') ? Response.json({value:'ek_test'}) : new Response('answer');
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return 123; });
  t.mock.method(globalThis, 'clearInterval', () => {});
  try {
    const close = startRealtimePreview(stream, text => texts.push(text), status => statuses.push(status));
    await new Promise(resolve => setImmediate(resolve));
    peer.channel.onopen();
    tick(); now = 1600; tick(); now = 2400; tick(); assert.deepEqual(sent, [], 'una pausa corta no corta la frase'); now = 2900; tick();
    assert.deepEqual(sent, [{ type:'input_audio_buffer.commit' }]);
    peer.channel.onmessage({data:JSON.stringify({type:'conversation.item.input_audio_transcription.delta', item_id:'a', delta:'Caries'})});
    peer.channel.onmessage({data:JSON.stringify({type:'conversation.item.input_audio_transcription.failed', item_id:'b'})});
    peer.channel.onmessage({data:JSON.stringify({type:'error', error:{code:'input_audio_buffer_commit_empty'}})});
    assert.equal(peer.closed, undefined, 'un turno fallido no apaga la vista');
    assert.deepEqual(texts, ['Caries']);
    assert.deepEqual(statuses, ['connecting','live']);
    close(); assert.equal(peer.closed, true); assert.equal(stopped, false);
  } finally {
    globalThis.RTCPeerConnection = saved.peer; globalThis.AudioContext = saved.context;
    globalThis.fetch = saved.fetch; Date.now = saved.now; t.mock.restoreAll();
  }
});

test('hablar de corrido no se corta a los siete segundos; se espera una pausa', () => {
  const run = (rmsAt, until) => {
    let turn = { voiceSince: 0, lastVoice: 0 };
    const commits = [];
    for (let now = 1000; now <= until; now += 100) {
      const step = nextPreviewTurn(turn, rmsAt(now), now);
      turn = step.turn;
      if (step.commit) commits.push(now);
    }
    return commits;
  };
  assert.deepEqual(run(() => 0.1, 19_000), []);
  // Pasados 12,5 s basta una pausa breve (aquí, a los 15 s); el tope es 25 s.
  assert.deepEqual(run(now => now >= 16_000 && now < 16_500 ? 0 : 0.1, 30_000), [16_300]);
  assert.deepEqual(run(() => 0.1, 27_000), [26_000]);
  assert.deepEqual(run(() => 0, 60_000), [], 'el silencio no cierra turnos');
});

/** Entorno simulado: cada intento crea su propio par WebRTC y su propia medición de audio. */
function fakeBrowser(t, { context, token }) {
  const saved = { peer: globalThis.RTCPeerConnection, context: globalThis.AudioContext, fetch: globalThis.fetch, now: Date.now };
  const env = { now: 1000, peers: [], ticks: [], urls: [], sent: [] };
  globalThis.RTCPeerConnection = class {
    constructor() { env.peers.push(this); this.channel = { readyState: 'open', send: value => env.sent.push(JSON.parse(value).type) }; }
    addTrack() {}
    createDataChannel() { return this.channel; }
    async createOffer() { return { sdp: 'offer' }; }
    async setLocalDescription() {}
    async setRemoteDescription() { this.answered = true; }
    close() { this.closed = true; }
  };
  globalThis.AudioContext = class {
    state = context.state;
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData: samples => samples.fill(context.level ?? 0) }; }
    createMediaStreamSource() { return { connect() {} }; }
    resume() { return context.resume(); }
    async close() { this.state = 'closed'; }
  };
  Date.now = () => env.now;
  globalThis.fetch = async url => { env.urls.push(url); return url.includes('live-session') ? token(url) : new Response('answer'); };
  t.mock.method(globalThis, 'setInterval', fn => env.ticks.push(fn));
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.after(() => { globalThis.RTCPeerConnection = saved.peer; globalThis.AudioContext = saved.context; globalThis.fetch = saved.fetch; Date.now = saved.now; });
  env.settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  return env;
}
const mic = { getAudioTracks: () => [{}] };
const ok = () => Response.json({ value: 'ek_test' });

test('iPhone: si el audio web queda suspendido, la vista conecta igual y cierra turnos por reloj', async t => {
  const env = fakeBrowser(t, { context: { state: 'suspended', resume: () => new Promise(() => {}) }, token: ok });
  const texts = [];
  const close = startRealtimePreview(mic, text => texts.push(text));
  await env.settle();
  assert.equal(env.peers[0].answered, true, 'no espera a resume()');
  env.peers[0].channel.onopen();
  for (; env.now <= 8000; env.now += 100) env.ticks[0]();
  assert.deepEqual(env.sent, ['input_audio_buffer.commit']);
  env.peers[0].channel.onmessage({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'a', delta: 'Caries' }) });
  assert.deepEqual(texts, ['Caries']);
  close();
});

test('si la sesión con glosario falla, reintenta con la básica y conserva lo escrito; si también falla, da el motivo', async t => {
  let calls = 0;
  const env = fakeBrowser(t, { context: { state: 'running' }, token: () => ++calls === 1 ? ok() : new Response('', { status: 503 }) });
  const statuses = [];
  startRealtimePreview(mic, () => {}, (status, reason) => statuses.push([status, reason]));
  await env.settle();
  env.peers[0].channel.onopen();
  env.peers[0].channel.onmessage({ data: JSON.stringify({ type: 'error', error: { code: 'invalid_value', message: 'no debe mostrarse' } }) });
  await env.settle();
  assert.deepEqual(env.urls.filter(url => url.includes('live-session')), ['/api/dictation/live-session', '/api/dictation/live-session?basico=1']);
  assert.equal(env.peers[0].closed, true);
  assert.deepEqual(statuses, [['connecting', undefined], ['live', undefined], ['connecting', undefined], ['unavailable', 'sesion_503']]);
});

test('conectada y con voz pero sin texto: cambia a la básica y sigue la frase', async t => {
  const env = fakeBrowser(t, { context: { state: 'running', level: 0.1 }, token: ok });
  const texts = [];
  const close = startRealtimePreview(mic, text => texts.push(text));
  await env.settle();
  env.peers[0].channel.onopen();
  for (; env.now <= 11_200; env.now += 100) env.ticks[0]();
  await env.settle();
  assert.equal(env.peers.length, 2);
  env.peers[1].channel.onmessage({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'b', delta: 'Resina' }) });
  assert.deepEqual(texts, ['Resina']);
  close();
});

test('un dictado que termina sin texto informa en qué paso quedó', async t => {
  const env = fakeBrowser(t, { context: { state: 'running' }, token: () => new Promise(() => {}) });
  const statuses = [];
  const close = startRealtimePreview(mic, () => {}, (status, reason) => statuses.push([status, reason]));
  await env.settle();
  env.now += 6000;
  close(); close();
  assert.deepEqual(statuses, [['connecting', undefined], ['unavailable', 'sin_texto_sesion']]);
});

/** Dictado completo con grabador simulado, en un computador con reconocimiento del navegador disponible. */
async function desktopDictation(t, { token, handlers }) {
  const env = fakeBrowser(t, { context: { state: 'running', level: 0.1 }, token });
  const saved = { recorder: globalThis.MediaRecorder, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), window: Object.getOwnPropertyDescriptor(globalThis, 'window') };
  const live = globalThis.fetch;
  env.recognizers = [];
  globalThis.window = { SpeechRecognition: class { constructor() { env.recognizers.push(this); } start() { this.started = true; } abort() {} } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Windows Chrome', mediaDevices: { getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [{}] }) } } });
  globalThis.MediaRecorder = class {
    static isTypeSupported() { return true; }
    constructor() { env.recorder = this; this.state = 'inactive'; this.mimeType = 'audio/webm'; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob([new Uint8Array(500)]) }); this.onstop(); }
  };
  globalThis.fetch = async (url, init) => url === '/api/audio-transcription' ? Response.json(init?.method ? { text: 'Texto definitivo.' } : { available: true }) : live(url);
  t.after(() => { globalThis.MediaRecorder = saved.recorder; Object.defineProperty(globalThis, 'navigator', saved.navigator); if (saved.window) Object.defineProperty(globalThis, 'window', saved.window); else delete globalThis.window; });
  const { createAudioTranscription } = await import('../lib/dictation/audio-transcription.ts');
  env.engine = createAudioTranscription();
  env.engine.start('', { onError: message => assert.fail(message), onEnd() {}, ...handlers });
  await env.settle(); await env.settle();
  return env;
}
const delta = text => ({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'a', delta: text }) });

test('computador: usa gpt-live-transcribe sin abrir el reconocimiento del navegador; el provisional va aparte', async t => {
  const finals = [], previews = [];
  const env = await desktopDictation(t, { token: ok, handlers: { onTranscript: text => finals.push(text), onPreview: text => previews.push(text) } });
  env.peers[0].channel.onopen();
  env.peers[0].channel.onmessage(delta('Resina'));
  assert.equal(env.recognizers.length, 0);
  assert.deepEqual(previews, ['Resina']);
  assert.deepEqual(finals, [], 'el provisional no llega como definitivo');
  env.now += 5000;
  env.engine.stop();
  await env.settle();
  assert.deepEqual(finals, ['Texto definitivo.']);
  env.engine.abort();
});

test('computador: si la vista de OpenAI falla, sigue el navegador desde lo ya escrito', async t => {
  let calls = 0;
  const previews = [], statuses = [];
  const env = await desktopDictation(t, { token: () => ++calls === 1 ? ok() : new Response('', { status: 503 }), handlers: { onTranscript() {}, onPreview: text => previews.push(text), onPreviewStatus: status => statuses.push(status) } });
  env.peers[0].channel.onopen();
  env.peers[0].channel.onmessage(delta('Resina'));
  env.peers[0].channel.onclose();
  await env.settle();
  assert.equal(env.recognizers.length, 1);
  assert.equal(env.recognizers[0].started, true);
  env.recognizers[0].onresult({ resultIndex: 0, results: [{ isFinal: true, length: 1, 0: { transcript: 'oclusal' } }] });
  assert.deepEqual(previews, ['Resina', 'Resina oclusal']);
  assert.equal(statuses.at(-1), 'live');
  assert.ok(!statuses.includes('unavailable'));
  env.engine.abort();
});
