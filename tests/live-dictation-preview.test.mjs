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
  // Pasados 20 s basta una pausa breve (aquí, a los 24 s).
  assert.deepEqual(run(now => now >= 24_000 && now < 24_500 ? 0 : 0.1, 30_000), [24_300]);
  assert.deepEqual(run(() => 0.1, 47_000), [46_000]);
  assert.deepEqual(run(() => 0, 60_000), [], 'el silencio no cierra turnos');
});
