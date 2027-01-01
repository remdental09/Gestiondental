import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedTranscriptionKeywords, transcribeDentalAudio, MAX_AUDIO_BYTES } from '../lib/dictation/openai-transcription.ts';
import { transcriptionKeywords } from '../lib/dictation/dental-lexicon.ts';
import { createAudioTranscription } from '../lib/dictation/audio-transcription.ts';

const audio = () => new Blob([new Uint8Array(500)], { type: 'audio/webm;codecs=opus' });

test('el contexto prioriza términos personales y limita las pistas de la solicitud', () => {
  const keywords = boundedTranscriptionKeywords(transcriptionKeywords('amplio'), ['Término personal', 'término personal', '<inseguro>', 'x'.repeat(81)]);
  assert.ok(keywords.length <= 900);
  assert.equal(keywords[0], 'Término personal');
  assert.equal(keywords.filter(k => k.toLowerCase() === 'término personal').length, 1);
  assert.ok(keywords.includes('destartraje subgingival'));
  assert.ok(keywords.includes('dígito verificador'));
  assert.ok(keywords.every(k => k.length <= 80 && !/[<>\r\n]/.test(k)));
});

test('un HTTP 400 sin parámetro baja a la lista corta y luego transcribe sin contexto opcional', async () => {
  const requests = [];
  const result = await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => {
    requests.push(init);
    return requests.length <= 2
      ? Response.json({ error: { type: 'invalid_request_error', code: null, param: null } }, { status: 400 })
      : Response.json({ text: 'Control de prueba.' });
  } });
  assert.equal(result.text, 'Control de prueba.');
  assert.equal(requests.length, 3);
  assert.equal(requests[0].signal, requests[2].signal);
  assert.ok([...requests[0].body.keys()].length < 990, 'OpenAI rechaza formularios de ~1.000 partes');
  assert.equal(requests[1].body.getAll('keywords[]').length, 64);
  assert.deepEqual([...requests[2].body.keys()].sort(), ['file', 'model', 'response_format']);
  assert.equal(requests[2].body.get('model'), 'gpt-transcribe');
  assert.equal(requests[2].body.get('file').size, requests[0].body.get('file').size);
  assert.equal(result.vocabulary, undefined);
});

test('un audio inválido o un fallo de credenciales no se reintenta sin contexto', async () => {
  for (const [status, code] of [[400, 'invalid_audio'], [401, 'invalid_api_key']]) {
    let calls = 0;
    await assert.rejects(transcribeDentalAudio(audio(), 'secret', { fetcher: async () => {
      calls++;
      return Response.json({ error: { code, param: 'file' } }, { status });
    } }));
    assert.equal(calls, 1);
  }
});
test('server sends audio with dental context and Spanish hints, never the secret in the form', async () => {
  let request;
  const result = await transcribeDentalAudio(audio(), 'test-secret', { fetcher: async (url, init) => { request = { url, init }; return Response.json({ text: 'Destartraje subgingival en seis sextantes.' }); } });
  assert.equal(result.text, 'Destartraje subgingival en seis sextantes.');
  assert.equal(request.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(request.init.headers.Authorization, 'Bearer test-secret');
  assert.equal(request.init.body.get('model'), 'gpt-transcribe');
  assert.deepEqual(request.init.body.getAll('languages[]'), ['es']);
  assert.ok(request.init.body.getAll('keywords[]').includes('destartraje subgingival'));
  assert.ok(request.init.body.getAll('keywords[]').includes('dígito verificador'));
  assert.match(request.init.body.get('prompt'), /RUN\/RUT, dígito verificador, fecha de nacimiento/);
  assert.equal(request.init.body.get('file').name, 'dictado.webm');
  assert.equal([...request.init.body.values()].some(v => String(v).includes('test-secret')), false);
});
test('short tooth commands use a narrow Spanish transcription context', async () => {
  let form;
  await transcribeDentalAudio(audio(), 'secret', { purpose: 'tooth_command', fetcher: async (_url, init) => {
    form = init.body;
    return Response.json({ text: 'Correcto.' });
  } });
  assert.match(form.get('prompt'), /Orden breve de un odontólogo en español de Chile/);
  assert.ok(form.getAll('keywords[]').includes('correcto'));
  assert.ok(form.getAll('keywords[]').includes('mesial'));
  assert.equal(form.getAll('keywords[]').includes('dígito verificador'), false);
});
test('server rejects empty, oversized and unsupported files before calling the provider', async () => {
  const fetcher = () => { throw new Error('should not fetch'); };
  for (const blob of [new Blob([], { type: 'audio/webm' }), new Blob(['text'], { type: 'text/plain' }), new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], { type: 'audio/webm' })]) {
    await assert.rejects(transcribeDentalAudio(blob, 'secret', { fetcher }), /Audio vacío/);
  }
});
test('missing new model uses a compatible OpenAI transcriber with the correct context fields', async () => {
  const requests = [];
  const signals = [];
  const result = await transcribeDentalAudio(audio(), 'secret', { fetcher: async (_url, init) => {
    requests.push(init.body);
    signals.push(init.signal);
    return requests.length === 1 ? new Response('', { status: 404 }) : Response.json({ text: 'Destartraje.' });
  } });
  assert.equal(result.model, 'gpt-4o-transcribe');
  assert.equal(requests.length, 2);
  assert.equal(signals[0], signals[1], 'fallback must reuse the original deadline');
  assert.equal(requests[1].get('language'), 'es');
  assert.deepEqual(requests[1].getAll('keywords[]'), []);
  assert.equal(requests[1].get('file').size, requests[0].get('file').size);
});
test('cancellation before fallback prevents a second provider request', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(transcribeDentalAudio(audio(), 'secret', { signal: controller.signal, fetcher: async () => {
    calls++; controller.abort(); return new Response('', { status: 404 });
  } }), { name: 'AbortError' });
  assert.equal(calls, 1);
});
test('provider failure and silence are explicit; provider body is not leaked', async () => {
  await assert.rejects(transcribeDentalAudio(audio(), 'secret', { fetcher: async () => new Response('private-provider-body', { status: 429 }) }), /límite|saldo/);
  await assert.rejects(transcribeDentalAudio(audio(), 'secret', { fetcher: async () => Response.json({ text: '' }) }), /No se reconoció voz/);
});

let clock = 1000;
class Recorder {
  static current;
  static isTypeSupported(type) { return type.startsWith('audio/mp4'); }
  constructor(_stream, options) { Recorder.current = this; this.mimeType = options.mimeType; this.state = 'inactive'; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; clock += 1000; queueMicrotask(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(500)], { type: this.mimeType }) }); this.onstop?.(); }); }
}
const tick = () => new Promise(resolve => setImmediate(resolve));
async function environment(callback) {
  const original = { fetch: globalThis.fetch, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), window: globalThis.window, MediaRecorder: globalThis.MediaRecorder, AudioContext: globalThis.AudioContext, now: Date.now };
  let stops = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { stops++; } }] }) } } });
  globalThis.window = {}; globalThis.MediaRecorder = Recorder; Date.now = () => clock;
  try { await callback(() => stops); }
  finally { globalThis.fetch = original.fetch; Object.defineProperty(globalThis, 'navigator', original.navigator); globalThis.window = original.window; globalThis.MediaRecorder = original.MediaRecorder; globalThis.AudioContext = original.AudioContext; Date.now = original.now; }
}
test('recording waits for audio transcription before ending and preserves the existing text', async () => environment(async stops => {
  const events = []; let release;
  globalThis.fetch = async (url, init) => url === '/api/audio-transcription' && !init.method ? Response.json({ available: true }) : new Promise(resolve => { release = resolve; });
  const engine = createAudioTranscription();
  engine.start('Nota previa.', { onStatus: s => events.push(s), onTranscript: text => events.push(text), onError: e => events.push(e), onEnd: () => events.push('ended') });
  await tick(); assert.equal(Recorder.current.mimeType, 'audio/mp4');
  engine.stop(); await tick(); assert.ok(stops() > 0); assert.ok(events.includes('transcribing')); assert.ok(!events.includes('ended'));
  release(Response.json({ text: 'Pulpectomía.' })); await tick();
  assert.deepEqual(events.slice(-3), ['Nota previa. Pulpectomía.', 'idle', 'ended']); engine.abort();
}));

test('permission denial stops live preview retries while audio recording continues', async () => environment(async () => {
  const previews = [];
  class Preview { constructor() { previews.push(this); } start() {} abort() {} }
  window.SpeechRecognition = Preview;
  globalThis.fetch = async () => Response.json({ available: true });
  const engine = createAudioTranscription();
  engine.start('', { onTranscript() {}, onError() {}, onEnd() {} });
  await tick();
  previews[0].onerror({ error: 'not-allowed' });
  previews[0].onend();
  assert.equal(previews.length, 1);
  assert.equal(Recorder.current.state, 'recording');
  engine.abort();
}));

test('preview retries use backoff and stop after three restarts', async t => environment(async () => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previews = [];
  class Preview { constructor() { previews.push(this); } start() {} abort() {} }
  window.SpeechRecognition = Preview;
  globalThis.fetch = async () => Response.json({ available: true });
  const engine = createAudioTranscription();
  engine.start('', { onTranscript() {}, onError() {}, onEnd() {} });
  await tick();
  for (const delay of [500, 1000, 2000]) {
    const previous = previews.length;
    previews.at(-1).onerror({ error: 'network' }); previews.at(-1).onend();
    assert.equal(previews.length, previous);
    t.mock.timers.tick(delay); assert.equal(previews.length, previous + 1);
  }
  previews.at(-1).onend(); t.mock.timers.tick(4000);
  assert.equal(previews.length, 4);
  engine.abort(); t.mock.timers.reset();
}));

test('availability timeout never opens microphone and gives a recoverable message', async t => environment(async () => {
  const controller = new AbortController(); let mediaCalls = 0;
  t.mock.method(AbortSignal, 'timeout', ms => { assert.equal(ms, 10000); return controller.signal; });
  navigator.mediaDevices.getUserMedia = async () => { mediaCalls++; throw new Error('unexpected'); };
  globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const errors = [];
  const engine = createAudioTranscription();
  engine.start('', { onTranscript() {}, onError: e => errors.push(e), onEnd() {} });
  controller.abort(new DOMException('timeout', 'TimeoutError')); await tick();
  assert.equal(mediaCalls, 0); assert.match(errors[0], /a tiempo/);
  engine.abort(); t.mock.restoreAll();
}));

test('retry keeps the measured duration without counting the waiting time', async () => environment(async () => {
  const durations = []; let calls = 0;
  globalThis.fetch = async (_url, init) => {
    if (!init.method) return Response.json({ available: true });
    durations.push(init.body.get('durationMs'));
    return ++calls === 1 ? Response.json({ error: 'temporal' }, { status: 502 }) : Response.json({ text: 'Control.' });
  };
  const engine = createAudioTranscription();
  engine.start('', { onTranscript() {}, onError() {}, onEnd() {} });
  await tick(); engine.stop(); await tick();
  clock += 10000; engine.retry(); await tick();
  assert.deepEqual(durations, ['1000', '1000']);
  engine.abort();
}));
test('failure keeps the same audio for retry; repeated retry cannot submit twice', async () => environment(async () => {
  let calls = 0; const texts = []; let release;
  globalThis.fetch = async (_url, init) => !init.method ? Response.json({ available: true }) : (++calls === 1 ? Response.json({ error: 'sin saldo' }, { status: 429 }) : new Promise(resolve => { release = resolve; }));
  const engine = createAudioTranscription();
  engine.start('', { onTranscript: s => texts.push(s), onError: () => {}, onEnd: () => texts.push('ended') });
  await tick(); engine.stop(); await tick(); assert.equal(engine.hasPendingAudio(), true); assert.deepEqual(texts, []);
  engine.retry(); engine.retry(); await tick(); assert.equal(calls, 2);
  release(Response.json({ text: 'Encía.' })); await tick(); assert.deepEqual(texts, ['Encía.', 'ended']); assert.equal(engine.hasPendingAudio(), false); engine.abort();
}));
test('abort during upload prevents callbacks from modifying a closed or different chart', async () => environment(async () => {
  let release; const texts = [];
  globalThis.fetch = async (_url, init) => !init.method ? Response.json({ available: true }) : new Promise(resolve => { release = resolve; });
  const engine = createAudioTranscription(); engine.start('', { onTranscript: s => texts.push(s), onError: s => texts.push(s), onEnd: () => texts.push('ended') });
  await tick(); engine.stop(); await tick(); engine.abort(); release(Response.json({ text: 'Respuesta tardía.' })); await tick(); assert.deepEqual(texts, []);
}));
test('missing configuration never opens the microphone', async () => environment(async stops => {
  const events = []; let mediaCalls = 0;
  navigator.mediaDevices.getUserMedia = async () => { mediaCalls++; throw new Error('should not capture'); };
  globalThis.fetch = async () => Response.json({ available: false });
  const engine = createAudioTranscription(); engine.start('', { onTranscript: () => {}, onError: e => events.push(e), onEnd: () => events.push('ended') }); await tick();
  assert.equal(mediaCalls, 0); assert.match(events[0], /OPENAI_API_KEY/); assert.equal(engine.hasPendingAudio(), false); assert.equal(stops(), 0); engine.abort();
}));

test('auto-answer recording ends after voice followed by silence and submits only once', async () => environment(async () => {
  class Analyzer {
    checks = 0;
    getFloatTimeDomainData(samples) { samples.fill(this.checks++ === 0 ? 0.05 : 0); clock += 300; }
  }
  class Context {
    state = 'running';
    createAnalyser() { this.analyser = new Analyzer(); return this.analyser; }
    createMediaStreamSource() { return { connect() {} }; }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  globalThis.AudioContext = Context;
  const requests = [];
  const transcripts = [];
  globalThis.fetch = async (_url, init) => {
    if (!init.method) return Response.json({ available: true });
    requests.push(init);
    return Response.json({ text: 'Caries distal, terminar.' });
  };
  const engine = createAudioTranscription();
  engine.start('', { onTranscript: text => transcripts.push(text), onError: error => transcripts.push(error), onEnd: () => transcripts.push('ended') }, { stopOnSilenceMs: 500 });
  for (let attempt = 0; attempt < 20 && !transcripts.includes('ended'); attempt++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(transcripts, ['Caries distal, terminar.', 'ended']);
  assert.equal(requests.length, 1);
  engine.abort();
}));

test('successive spoken commands reuse availability and send their narrow purpose', async () => environment(async () => {
  let availabilityChecks = 0;
  const purposes = [];
  globalThis.fetch = async (_url, init) => {
    if (!init.method) { availabilityChecks++; return Response.json({ available: true }); }
    purposes.push(init.body.get('purpose'));
    return Response.json({ text: 'Correcto.' });
  };
  const engine = createAudioTranscription();
  const transcripts = [];
  for (let index = 0; index < 2; index++) {
    engine.start('', { onTranscript: text => transcripts.push(text), onError: error => transcripts.push(error), onEnd: () => transcripts.push('ended') }, { purpose: 'tooth_command' });
    await tick();
    engine.stop();
    await tick();
  }
  assert.equal(availabilityChecks, 1);
  assert.deepEqual(purposes, ['tooth_command', 'tooth_command']);
  assert.deepEqual(transcripts, ['Correcto.', 'ended', 'Correcto.', 'ended']);
  engine.abort();
}));

test('live preview emits spoken words while recording and OpenAI replaces them on stop', async () => environment(async () => {
  const previews = [];
  class FakePreview {
    constructor() { previews.push(this); }
    start() {}
    abort() { this.aborted = true; }
  }
  globalThis.window = { SpeechRecognition: FakePreview };
  const calls = [];
  let release;
  globalThis.fetch = async (_url, init) => !init.method ? Response.json({ available: true }) : new Promise(resolve => { release = resolve; });
  const engine = createAudioTranscription();
  engine.start('Previo.', { onTranscript: (text, interim) => calls.push([text, interim]), onError: () => {}, onEnd: () => calls.push(['ended', '']) });
  await tick();
  assert.equal(previews.length, 1);
  previews[0].onresult?.({ resultIndex: 0, results: [{ isFinal: false, length: 1, 0: { transcript: 'cementación provisoria' } }] });
  assert.deepEqual(calls.at(-1), ['Previo.', 'cementación provisoria']);
  engine.stop();
  await tick();
  assert.equal(previews[0].aborted, true);
  release(Response.json({ text: 'Cementación provisoria con vidrio ionómero.' }));
  await tick();
  assert.deepEqual(calls.slice(-2), [['Previo. Cementación provisoria con vidrio ionómero.', ''], ['ended', '']]);
  engine.abort();
}));

test('rescate breve con glosario acotado y diagnóstico de voz vacía sin repetir audio', async()=>{
  let calls=0, terms;
  const fetcher=async(_,init)=>{
    calls++; terms=init.body.getAll('keywords[]');
    return Response.json({text:'  '});
  };
  await assert.rejects(transcribeDentalAudio(audio(),'test',{fetcher,recoverySeconds:3,personalKeywords:['término personal']}),{name:'EmptyRecoverySpeech'});
  assert.equal(calls,1);
  assert.ok(terms.includes('término personal') && terms.length<=64);
});
