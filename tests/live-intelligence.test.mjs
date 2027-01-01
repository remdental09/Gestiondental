import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fallbackIntelligence, isDelegationConfigRejection, liveIntelligence } from '../lib/live-intelligence.ts';

test('Niza razona en medium por defecto con el modelo de delegación nuevo', () => {
  assert.deepEqual(liveIntelligence(), { model: 'gpt-6-luna', reasoning: { effort: 'medium' } });
});

test('el esfuerzo y el modelo se pueden ajustar desde el Worker sin tocar código', () => {
  assert.deepEqual(liveIntelligence({ NIZA_REASONING_EFFORT: 'Medium' }).reasoning, { effort: 'medium' });
  assert.deepEqual(liveIntelligence({ NIZA_REASONING_EFFORT: 'altísimo' }).reasoning, { effort: 'medium' });
  assert.equal(liveIntelligence({ NIZA_DELEGATION_MODEL: 'gpt-6-sol' }).model, 'gpt-6-sol');
  assert.equal(liveIntelligence({ NIZA_DELEGATION_MODEL: 'gpt-4.1-mini' }).reasoning, null);
});

test('si OpenAI rechaza el modelo, se reintenta con la configuración anterior', () => {
  assert.deepEqual(fallbackIntelligence(), { model: 'gpt-4.1-mini', reasoning: null });
  assert.ok(isDelegationConfigRejection(400, '', 'session.delegation.responses.model'));
  assert.ok(isDelegationConfigRejection(403, 'model_not_found', ''));
  assert.ok(!isDelegationConfigRejection(401, 'invalid_api_key', ''));
  assert.ok(!isDelegationConfigRejection(400, '', 'session.idle_timeout_s'));
  assert.ok(!isDelegationConfigRejection(400, 'invalid_request_error', 'session.delegation.responses.tools[0].parameters'));
  assert.ok(!isDelegationConfigRejection(400, 'model_not_found', 'session.model'));
  assert.ok(!isDelegationConfigRejection(400, 'invalid_request_error', 'transport.sdp'));
  assert.ok(isDelegationConfigRejection(400, 'unsupported_value', 'session.delegation.responses.reasoning.effort'));
});

test('la ruta de sesión usa el ajuste de inteligencia', () => {
  const route = (readFileSync(new URL('../app/api/live/session/route.ts', import.meta.url), 'utf8') + readFileSync(new URL('../lib/niza-instructions.ts', import.meta.url), 'utf8'));
  assert.match(route, /liveIntelligence\(/);
  assert.doesNotMatch(route, /model: "gpt-4\.1-mini"/);
});
