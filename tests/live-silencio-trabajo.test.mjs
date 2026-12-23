import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVE_ANSWER_IDLE_SECONDS, nizaOwesReport, REPORT_IDLE_NOTICE, silenceVerdict } from '../lib/live-idle.ts';
import { SilenceTrace, silenceSummary, traceLabel } from '../lib/live-silence-trace.ts';

// Segundo reporte de Luis (15-dic-2026): «me quedo callado esperando que termine y que me avise cuando terminó, pero corta».
const S = 1000;
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const clock = (over = {}) => ({ now: 0, startedAt: 0, lastActivityAt: null, working: false, lastWorkAt: null, holdSeconds: 0, ...over });

test('Niza terminó de trabajar y aún no avisa: espera 45 s, no 15', () => {
  // Luis pidió anular a los 10 s; Niza trabajó hasta los 40 s y todavía no dice nada.
  const owes = nizaOwesReport(40 * S, 12 * S);
  assert.equal(owes, true);
  const at = now => silenceVerdict(clock({ now: now * S, lastActivityAt: 12 * S, lastWorkAt: 40 * S, owesReport: owes }));
  assert.deepEqual(at(55), { close: false }, 'antes cortaba aquí, a los 15 s de terminar el trabajo');
  assert.deepEqual(at(40 + LIVE_ANSWER_IDLE_SECONDS - 1), { close: false });
  assert.deepEqual(at(40 + LIVE_ANSWER_IDLE_SECONDS), { close: true, reason: 'no_report' });
  assert.match(REPORT_IDLE_NOTICE, /Revisa la pantalla/);
});

test('cuando Niza ya avisó el resultado, vuelven los 15 s', () => {
  assert.equal(nizaOwesReport(40 * S, 43 * S), false);
  assert.equal(nizaOwesReport(null, null), false);
  assert.equal(nizaOwesReport(5 * S, null), true);
  assert.deepEqual(silenceVerdict(clock({ now: 58 * S, lastActivityAt: 43 * S, lastWorkAt: 40 * S, owesReport: false })), { close: true, reason: 'idle' });
});

test('simulación: función lenta + error del proveedor + silencio del profesional', () => {
  // Reproduce el caso con los mismos pasos del panel: pide → error «ya hay una respuesta» → la respuesta sigue → termina → avisa.
  const active = new Set();
  let pending = 0, busy = false, lastWork = null, lastActivity = 0, nizaVoice = 0;
  const step = (t, event) => {
    const now = t * S;
    if (event === 'created') { active.add('r1'); busy = true; lastWork = now; }
    if (event === 'call') { pending += 1; lastWork = now; }
    if (event === 'call_done') { pending -= 1; lastWork = now; }
    if (event === 'error') { busy = active.size > 0; lastWork = now; } // regla nueva: el error no borra respuestas en curso
    if (event === 'completed') { active.delete('r1'); busy = active.size > 0; lastWork = now; }
    if (event === 'niza_voice') { lastActivity = now; nizaVoice = now; }
  };
  const verdictAt = t => {
    const now = t * S, working = pending > 0 || busy;
    if (working) lastWork = now;
    return silenceVerdict(clock({ now, lastActivityAt: lastActivity, working, lastWorkAt: lastWork, owesReport: nizaOwesReport(lastWork, nizaVoice || null) }));
  };
  step(0, 'niza_voice'); // «Voy a anular la hora, un momento»
  step(1, 'created'); step(2, 'call'); step(6, 'call_done'); step(6, 'error');
  for (let t = 7; t <= 40; t++) assert.deepEqual(verdictAt(t), { close: false }, 'sigue trabajando a los ' + t + ' s');
  step(41, 'completed');
  for (let t = 42; t <= 70; t++) assert.deepEqual(verdictAt(t), { close: false }, 'esperando el aviso a los ' + t + ' s');
  step(71, 'niza_voice'); // «Listo, quedó anulada»
  assert.deepEqual(verdictAt(85), { close: false });
  assert.deepEqual(verdictAt(86), { close: true, reason: 'idle' });
});

test('el diagnóstico guarda solo eventos técnicos y cabe en una línea de fallos', () => {
  const trace = new SilenceTrace();
  const t0 = 1_000_000;
  trace.push(traceLabel({ type: 'session.input_transcript.done', transcript: 'Anula la hora de Juan Pérez' }), t0);
  trace.push(traceLabel({ type: 'session.delegation.created' }), t0 + 500);
  trace.push(traceLabel({ type: 'response.event', event: { type: 'response.created', response: { id: 'r1' } } }), t0 + 600);
  trace.push(traceLabel({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', name: 'cancel_appointment', arguments: '{"patient":"Juan Pérez"}' } } }), t0 + 2000);
  trace.push('fin cancel_appointment', t0 + 5000);
  trace.push(traceLabel({ type: 'error', error: { code: 'conversation_already_has_active_response', message: 'Juan Pérez' } }), t0 + 5100);
  trace.push(traceLabel({ type: 'session.output_audio.delta', delta: 'xxx' }), t0 + 5200);
  const line = silenceSummary({ now: t0 + 20000, reason: 'idle', userVoiceAt: t0, nizaVoiceAt: null, lastWorkAt: t0 + 5100, pendingCalls: 0, responseBusy: false, entries: trace.recent() });
  assert.ok(line.length <= 200, line);
  assert.doesNotMatch(line, /Juan|Pérez/);
  assert.match(line, /pide cancel_appointment/);
  assert.match(line, /error conversation_already_has_active_response/);
  assert.match(line, /Niza nunca/);
});

test('el panel: el error no borra respuestas en curso, medidor de voz en todas las vistas y registro del corte', () => {
  const panel = read('../components/gpt-live-panel.tsx');
  const errorBlock = panel.match(/if \(message\.type === "error"\) \{\n\s*\/\/ Los rechazos[\s\S]*?\n\s*\}/)?.[0] ?? '';
  assert.ok(errorBlock, 'bloque de error');
  assert.doesNotMatch(errorBlock, /activeResponseIdsRef\.current\.clear\(\)/);
  assert.match(errorBlock, /responseBusyRef\.current = activeResponseIdsRef\.current\.size > 0/);
  const transport = panel.slice(panel.indexOf("if (startsInChat) {\n        channel = new NizaTextChannel"), panel.indexOf("voicePeer.ontrack = event"));
  const [chat, voice] = transport.split("} else {");
  assert.ok(chat.includes("new NizaTextChannel"));
  assert.doesNotMatch(chat, /new NizaVoiceHalo|acquireMicStream/);
  assert.match(voice, /micReady = acquireMicStream[\s\S]+voiceHaloRef\.current = new NizaVoiceHalo\(\)/);
  assert.equal(panel.match(/new NizaVoiceHalo\(\)/g)?.length,1);
  assert.match(panel, /const owesReport = nizaOwesReport\(/);
  assert.match(panel, /REPORT_IDLE_NOTICE/);
  assert.match(panel, /tool: "corte_silencio"/);
  assert.match(panel, /silenceTraceRef\.current\.push\(traceLabel\(message\)\)/);
});

test('la línea guardada conserva los segundos (Codex) y sigue sin nombres de pacientes', async () => {
  const { recordLiveFailure } = await import('../lib/live-failures.ts');
  const memory = new Map();
  const storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) };
  const t0 = 2_000_000;
  const trace = new SilenceTrace();
  trace.push(traceLabel({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', name: 'cancel_appointment' } } }), t0);
  trace.push(traceLabel({ type: 'error', error: { code: 'conversation_already_has_active_response' } }), t0 + 3000);
  const message = silenceSummary({ now: t0 + 90000, reason: 'idle', userVoiceAt: t0 - 2000, nizaVoiceAt: t0 + 1000, lastWorkAt: t0 + 45000, pendingCalls: 0, responseBusy: false, entries: trace.recent() });
  const [entry] = recordLiveFailure({ tool: 'corte_silencio', screen: 'Agenda', message, names: ['Juan Pérez'], technical: true }, storage);
  assert.match(entry.reason, /prof 92s, Niza 89s, trabajo 45s/);
  assert.match(entry.reason, /pide cancel_appointment -90/);
  // Un texto libre marcado como técnico igual pasa por el filtro de datos de pacientes.
  const [, free] = recordLiveFailure({ tool: 'corte_silencio', screen: 'Agenda', message: 'Juan Pérez 12.345.678-9 «hola»', names: ['Juan Pérez'], technical: true }, storage);
  assert.doesNotMatch(free.reason, /Juan|Pérez|345/);
});
